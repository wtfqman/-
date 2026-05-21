const crypto = require('node:crypto');
const { AppError } = require('../../utils/errors');
const { createLogger } = require('../../utils/logger');

const logger = createLogger('payment-service');
const REUSABLE_PAYMENT_STATUSES = ['PENDING', 'WAITING_FOR_CAPTURE'];
const FINAL_PAYMENT_STATUSES = ['SUCCEEDED', 'CANCELED', 'FAILED'];

function stringifyRawPayload(payload) {
  if (payload === undefined || payload === null) return null;
  return JSON.stringify(payload);
}

function assertPaymentOwner(payment, expectedUserId) {
  if (expectedUserId === undefined || expectedUserId === null) return;

  if (Number(payment.userId) !== Number(expectedUserId)) {
    throw new AppError('Payment belongs to another user', {
      code: 'PAYMENT_FORBIDDEN',
      userMessage: 'Этот платёж принадлежит другому пользователю.',
    });
  }
}

function amountValueToKopecks(value) {
  const number = Number.parseFloat(String(value || '0'));
  if (!Number.isFinite(number)) return null;
  return Math.round(number * 100);
}

function assertSuccessfulProviderPaymentMatches(payment, providerPayment) {
  const payload = providerPayment.rawPayload || {};
  const payloadAmount = amountValueToKopecks(payload.amount?.value);
  const payloadCurrency = payload.amount?.currency;
  const metadata = payload.metadata || {};

  const checks = [
    {
      ok: payload.id === payment.externalId,
      message: 'external id mismatch',
    },
    {
      ok: payload.paid === true || payload.status === 'succeeded',
      message: 'provider payment is not paid',
    },
    {
      ok: payloadAmount === payment.amount,
      message: 'amount mismatch',
    },
    {
      ok: payloadCurrency === payment.currency,
      message: 'currency mismatch',
    },
    {
      ok: metadata.internalPaymentId === String(payment.id),
      message: 'internal payment id metadata mismatch',
    },
    {
      ok: metadata.userId === String(payment.userId),
      message: 'user metadata mismatch',
    },
    {
      ok: metadata.categoryId === String(payment.categoryId),
      message: 'category metadata mismatch',
    },
    {
      ok: metadata.bundleId === String(payment.bundleId),
      message: 'bundle metadata mismatch',
    },
  ];

  const failedCheck = checks.find((check) => !check.ok);
  if (!failedCheck) return;

  logger.error(
    {
      paymentId: payment.id,
      externalId: payment.externalId,
      providerExternalId: payload.id,
      providerStatus: payload.status,
      providerAmount: payload.amount,
      metadata,
      reason: failedCheck.message,
    },
    'YooKassa payment integrity check failed'
  );

  throw new AppError('YooKassa payment integrity check failed', {
    code: 'PAYMENT_INTEGRITY_FAILED',
    userMessage:
      'Платёж не прошёл внутреннюю проверку. Напишите владельцу, пожалуйста.',
  });
}

function createPaymentService({
  paymentRepository,
  bundleRepository,
  purchaseRepository,
  orderService,
  provider,
}) {
  async function restorePurchasedBundleAccess(user, bundleId) {
    const purchase = await purchaseRepository.findByUserAndBundle(user.id, bundleId);

    if (purchase?.status !== 'ACTIVE') {
      return {
        alreadyPurchased: false,
        purchase: null,
        bundle: null,
      };
    }

    logger.info(
      { userId: user.id, bundleId, purchaseId: purchase.id },
      'Purchased bundle access restored'
    );

    return {
      alreadyPurchased: true,
      purchase,
      bundle: purchase.bundle,
    };
  }

  async function markPaymentPaid(paymentId, rawPayload = null) {
    return orderService.markPaymentPaid(paymentId, rawPayload);
  }

  async function handleSuccessfulPayment(paymentId, rawPayload = null) {
    return markPaymentPaid(paymentId, rawPayload);
  }

  async function updatePaymentStatusFromProvider(payment, providerPayment) {
    await paymentRepository.update(payment.id, {
      status: providerPayment.status,
      rawPayload: stringifyRawPayload(providerPayment.rawPayload),
    });

    return {
      ...payment,
      status: providerPayment.status,
      rawPayload: stringifyRawPayload(providerPayment.rawPayload),
    };
  }

  async function assertAndPersistSuccessfulPaymentIntegrity(payment, providerPayment) {
    try {
      assertSuccessfulProviderPaymentMatches(payment, providerPayment);
    } catch (error) {
      await paymentRepository
        .update(payment.id, {
          status: 'FAILED',
          rawPayload: stringifyRawPayload({
            integrityError: error.message,
            providerPayment: providerPayment.rawPayload,
          }),
        })
        .catch((dbError) => {
          logger.error(
            { dbError, paymentId: payment.id },
            'Failed to persist payment integrity failure'
          );
        });

      throw error;
    }
  }

  async function refreshReusablePayment(payment) {
    if (!payment?.externalId) return null;

    const providerPayment = await provider.getPayment(payment.externalId);
    const refreshedPayment = await updatePaymentStatusFromProvider(payment, providerPayment);

    if (providerPayment.status === 'SUCCEEDED') {
      await assertAndPersistSuccessfulPaymentIntegrity(payment, providerPayment);
      const paidResult = await handleSuccessfulPayment(payment.id, providerPayment.rawPayload);
      return {
        alreadyPurchased: true,
        payment: paidResult.payment,
        purchase: paidResult.purchase,
        bundle: paidResult.purchase?.bundle || payment.bundle,
        isNewSuccess: paidResult.isNewSuccess,
      };
    }

    if (REUSABLE_PAYMENT_STATUSES.includes(providerPayment.status) && payment.confirmationUrl) {
      logger.info(
        { paymentId: payment.id, userId: payment.userId, bundleId: payment.bundleId },
        'Reusing existing pending payment'
      );

      return {
        alreadyPurchased: false,
        reused: true,
        payment: refreshedPayment,
        bundle: payment.bundle,
      };
    }

    return null;
  }

  async function createPayment(user, bundleId) {
    const bundle = await bundleRepository.findActiveById(bundleId);
    if (!bundle) {
      throw new AppError('Bundle not found', {
        code: 'BUNDLE_NOT_FOUND',
        userMessage: 'Подборка не найдена или временно отключена.',
      });
    }

    const restoredAccess = await restorePurchasedBundleAccess(user, bundle.id);
    if (restoredAccess.alreadyPurchased) {
      return restoredAccess;
    }

    if (!user.receiptEmail) {
      throw new AppError('Receipt email is missing', {
        code: 'RECEIPT_EMAIL_MISSING',
        userMessage: 'Для оплаты нужен email, куда ЮKassa отправит чек.',
      });
    }

    const latestReusablePayment = await paymentRepository.findLatestForUserAndBundle(
      user.id,
      bundle.id,
      REUSABLE_PAYMENT_STATUSES
    );
    const reusablePayment = await refreshReusablePayment(latestReusablePayment);
    if (reusablePayment) return reusablePayment;

    const payment = await paymentRepository.createPending({
      provider: 'YOOKASSA',
      status: 'PENDING',
      amount: bundle.priceAmount,
      currency: bundle.currency,
      idempotenceKey: crypto.randomUUID(),
      userId: user.id,
      categoryId: bundle.categoryId,
      bundleId: bundle.id,
    });

    try {
      const providerPayment = await provider.createPayment({
        payment,
        user,
        bundle,
      });

      const updatedPayment = await paymentRepository.update(payment.id, {
        externalId: providerPayment.externalId,
        status: providerPayment.status,
        confirmationUrl: providerPayment.confirmationUrl,
        rawPayload: stringifyRawPayload(providerPayment.rawPayload),
      });

      logger.info(
        {
          paymentId: updatedPayment.id,
          externalId: updatedPayment.externalId,
          userId: user.id,
          categoryId: bundle.categoryId,
          bundleId: bundle.id,
          status: updatedPayment.status,
        },
        'Payment saved'
      );

      return {
        alreadyPurchased: false,
        payment: updatedPayment,
        bundle,
      };
    } catch (error) {
      await paymentRepository
        .update(payment.id, {
          status: 'FAILED',
          rawPayload: stringifyRawPayload({ code: error.code, message: error.message }),
        })
        .catch((dbError) => {
          logger.error({ dbError, paymentId: payment.id }, 'Failed to mark payment failed');
        });

      throw error;
    }
  }

  async function checkPaymentStatus(paymentId, options = {}) {
    const payment = await paymentRepository.findById(paymentId);
    if (!payment) {
      throw new AppError('Payment not found', {
        code: 'PAYMENT_NOT_FOUND',
        userMessage: 'Платёж не найден.',
      });
    }

    assertPaymentOwner(payment, options.expectedUserId);

    if (!payment.externalId) {
      throw new AppError('Payment external id is missing', {
        code: 'PAYMENT_EXTERNAL_ID_MISSING',
        userMessage: 'Платёж ещё не был создан у провайдера.',
      });
    }

    const providerPayment = await provider.getPayment(payment.externalId);
    const statusChanged = providerPayment.status !== payment.status;
    const isFinalStatus = FINAL_PAYMENT_STATUSES.includes(providerPayment.status);
    const statusLogPayload = {
      paymentId: payment.id,
      externalId: payment.externalId,
      previousStatus: payment.status,
      status: providerPayment.status,
    };

    if (statusChanged || isFinalStatus) {
      logger.info(
        statusLogPayload,
        statusChanged ? 'Payment status changed' : 'Payment status checked'
      );
    } else {
      logger.debug(statusLogPayload, 'Payment status checked');
    }

    if (providerPayment.status === 'SUCCEEDED') {
      await assertAndPersistSuccessfulPaymentIntegrity(payment, providerPayment);
      return handleSuccessfulPayment(payment.id, providerPayment.rawPayload);
    }

    const refreshedPayment = await updatePaymentStatusFromProvider(payment, providerPayment);

    return {
      payment: refreshedPayment,
      purchase: null,
      isNewSuccess: false,
    };
  }

  async function handleYooKassaWebhook(payload) {
    const event = payload?.event;
    const object = payload?.object;

    if (!event || !object?.id) {
      throw new AppError('Invalid YooKassa webhook payload', {
        code: 'INVALID_YOOKASSA_WEBHOOK',
        userMessage: 'Некорректное событие платежа.',
      });
    }

    const payment = await paymentRepository.findByExternalId(object.id);
    if (!payment) {
      throw new AppError(`Payment not found by external id ${object.id}`, {
        code: 'PAYMENT_NOT_FOUND',
        userMessage: 'Платёж не найден.',
      });
    }

    const providerPayment = await provider.getPayment(object.id);
    const rawPayload = {
      webhook: payload,
      providerPayment: providerPayment.rawPayload,
    };

    logger.info(
      {
        event,
        paymentId: payment.id,
        externalId: object.id,
        status: providerPayment.status,
      },
      'YooKassa webhook verified'
    );

    if (providerPayment.status === 'SUCCEEDED') {
      await assertAndPersistSuccessfulPaymentIntegrity(payment, providerPayment);
      return handleSuccessfulPayment(payment.id, rawPayload);
    }

    await paymentRepository.update(payment.id, {
      status: providerPayment.status,
      rawPayload: stringifyRawPayload(rawPayload),
    });

    return {
      payment: {
        ...payment,
        status: providerPayment.status,
      },
      purchase: null,
      isNewSuccess: false,
    };
  }

  return {
    createPayment,
    createPaymentForBundle: createPayment,
    checkPaymentStatus,
    syncPaymentStatus: checkPaymentStatus,
    markPaymentPaid,
    handleSuccessfulPayment,
    restorePurchasedBundleAccess,
    handleYooKassaWebhook,
    listRecentPayments(limit) {
      return paymentRepository.listRecent(limit);
    },
  };
}

module.exports = {
  createPaymentService,
};
