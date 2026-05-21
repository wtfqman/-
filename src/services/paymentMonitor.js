const { createLogger } = require('../utils/logger');

const logger = createLogger('payment-monitor');

function normalizePositiveInt(value, fallback) {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) return fallback;
  return number;
}

function createPaymentMonitor({
  bot,
  paymentRepository,
  paymentService,
  deliveryService,
  config,
}) {
  const intervalMs = normalizePositiveInt(config.intervalMs, 10000);
  const batchSize = normalizePositiveInt(config.batchSize, 20);
  const deliveryRetryLimit = normalizePositiveInt(config.deliveryRetryLimit, 5);

  let timer = null;
  let isRunning = false;
  let isStopped = true;

  async function deliverPurchaseFromPayment(payment, source) {
    if (!payment.purchase || payment.deliveredAt) return;

    await deliveryService.deliverPurchase(
      bot.telegram,
      payment.user.telegramId.toString(),
      payment.purchase.id,
      { expectedUserId: payment.userId }
    );

    logger.info(
      {
        source,
        paymentId: payment.id,
        purchaseId: payment.purchase.id,
        userId: payment.userId,
        bundleId: payment.bundleId,
      },
      'Paid bundle delivered automatically'
    );
  }

  async function deliverSuccessfulResult(result, source) {
    if (!result?.purchase || result.payment?.status !== 'SUCCEEDED' || !result.isNewSuccess) {
      return;
    }

    await deliveryService.deliverPurchase(
      bot.telegram,
      result.purchase.user.telegramId.toString(),
      result.purchase.id,
      { expectedUserId: result.purchase.userId }
    );

    logger.info(
      {
        source,
        paymentId: result.payment.id,
        purchaseId: result.purchase.id,
        userId: result.purchase.userId,
        bundleId: result.purchase.bundleId,
      },
      'New paid bundle delivered automatically'
    );
  }

  async function checkPendingPayments() {
    const payments = await paymentRepository.listPendingForAutoCheck(batchSize, {
      minIntervalMs: intervalMs,
    });

    for (const payment of payments) {
      try {
        const result = await paymentService.checkPaymentStatus(payment.id);
        await deliverSuccessfulResult(result, 'status-check');
      } catch (error) {
        logger.error(
          {
            error,
            paymentId: payment.id,
            externalId: payment.externalId,
            userId: payment.userId,
            bundleId: payment.bundleId,
          },
          'Automatic payment status check failed'
        );
      }
    }
  }

  async function retryPaidUndeliveredPayments() {
    const payments = await paymentRepository.listPaidUndelivered(
      batchSize,
      deliveryRetryLimit
    );

    for (const payment of payments) {
      try {
        await deliverPurchaseFromPayment(payment, 'delivery-retry');
      } catch (error) {
        logger.error(
          {
            error,
            paymentId: payment.id,
            purchaseId: payment.purchase?.id,
            userId: payment.userId,
            bundleId: payment.bundleId,
          },
          'Automatic paid bundle delivery failed'
        );
      }
    }
  }

  async function tick() {
    if (isRunning || isStopped) return;
    isRunning = true;

    try {
      await checkPendingPayments();
      await retryPaidUndeliveredPayments();
    } catch (error) {
      logger.error({ error }, 'Automatic payment monitor tick failed');
    } finally {
      isRunning = false;
      if (!isStopped) {
        timer = setTimeout(tick, intervalMs);
      }
    }
  }

  return {
    start() {
      if (timer || !config.enabled) return;
      isStopped = false;
      logger.info(
        { intervalMs, batchSize, deliveryRetryLimit },
        'Automatic YooKassa payment monitor started'
      );
      timer = setTimeout(tick, 1000);
    },

    close() {
      isStopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

module.exports = {
  createPaymentMonitor,
};
