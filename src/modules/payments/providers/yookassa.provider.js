const { AppError } = require('../../../utils/errors');
const { createLogger } = require('../../../utils/logger');

const logger = createLogger('yookassa-provider');
const API_URL = 'https://api.yookassa.ru/v3';

function mapYooKassaStatus(status) {
  if (status === 'succeeded') return 'SUCCEEDED';
  if (status === 'waiting_for_capture') return 'WAITING_FOR_CAPTURE';
  if (status === 'canceled') return 'CANCELED';
  if (status === 'pending') return 'PENDING';
  return 'FAILED';
}

function amountToYooKassaValue(amount) {
  return (amount / 100).toFixed(2);
}

function createAuthHeader(shopId, secretKey) {
  return `Basic ${Buffer.from(`${shopId}:${secretKey}`).toString('base64')}`;
}

function buildPaymentReturnUrl(returnUrl, paymentId) {
  if (!returnUrl) return '';

  try {
    const url = new URL(returnUrl);
    const isTelegramBotLink = ['t.me', 'telegram.me'].includes(url.hostname.toLowerCase());

    if (isTelegramBotLink) {
      url.searchParams.set('start', `payment_${paymentId}`);
    } else {
      url.searchParams.set('paymentId', String(paymentId));
    }

    return url.toString();
  } catch (_error) {
    return returnUrl;
  }
}

function truncateReceiptDescription(value) {
  const text = String(value || '').trim();
  return text.length > 128 ? `${text.slice(0, 125)}...` : text;
}

function getBrandName(config) {
  return String(config.brandName || 'AirBubbles').trim() || 'AirBubbles';
}

function buildPaymentDescription({ bundle, config }) {
  return truncateReceiptDescription(`${getBrandName(config)} - ${bundle.title}`);
}

function buildReceipt({ payment, user, bundle, config }) {
  if (!user.receiptEmail) {
    throw new AppError('Receipt email is missing', {
      code: 'RECEIPT_EMAIL_MISSING',
      userMessage: 'Для оплаты нужен email, куда ЮKassa отправит чек.',
    });
  }

  return {
    customer: {
      email: user.receiptEmail,
    },
    items: [
      {
        description: buildPaymentDescription({ bundle, config }),
        quantity: 1,
        amount: {
          value: amountToYooKassaValue(payment.amount),
          currency: payment.currency,
        },
        vat_code: config.receipt.vatCode,
        payment_mode: config.receipt.paymentMode,
        payment_subject: config.receipt.paymentSubject,
        measure: config.receipt.measure,
      },
    ],
    internet: true,
    timezone: config.receipt.timezone,
  };
}

function createYooKassaProvider({ config }) {
  function assertConfigured() {
    if (!config.shopId || !config.secretKey || !config.returnUrl) {
      throw new AppError('YooKassa is not configured', {
        code: 'YOOKASSA_NOT_CONFIGURED',
        userMessage:
          'Оплата пока не настроена. Напишите владельцу, чтобы оформить покупку вручную.',
      });
    }
  }

  async function request(path, options = {}, userMessage = 'Не удалось связаться с платёжной системой. Попробуйте позже.') {
    assertConfigured();

    const response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        Authorization: createAuthHeader(config.shopId, config.secretKey),
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });

    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      logger.error({ status: response.status, payload }, 'YooKassa request failed');
      throw new AppError('YooKassa request failed', {
        code: 'YOOKASSA_REQUEST_FAILED',
        userMessage,
      });
    }

    return payload;
  }

  return {
    async createPayment({ payment, user, bundle }) {
      logger.info(
        { paymentId: payment.id, userId: user.id, bundleId: bundle.id, amount: payment.amount },
        'Creating YooKassa payment'
      );

      const payload = await request(
        '/payments',
        {
          method: 'POST',
          headers: {
            'Idempotence-Key': payment.idempotenceKey,
          },
          body: JSON.stringify({
            amount: {
              value: amountToYooKassaValue(payment.amount),
              currency: payment.currency,
            },
            capture: true,
            confirmation: {
              type: 'redirect',
              return_url: buildPaymentReturnUrl(config.returnUrl, payment.id),
            },
            description: buildPaymentDescription({ bundle, config }),
            metadata: {
              internalPaymentId: String(payment.id),
              userId: String(user.id),
              telegramId: String(user.telegramId),
              categoryId: String(bundle.categoryId),
              bundleId: String(bundle.id),
              brandName: getBrandName(config),
            },
            receipt: buildReceipt({ payment, user, bundle, config }),
          }),
        },
        'Не удалось создать платёж. Попробуйте позже или напишите владельцу.'
      );

      logger.info(
        { paymentId: payment.id, externalId: payload.id, status: payload.status },
        'YooKassa payment created'
      );

      return {
        externalId: payload.id,
        status: mapYooKassaStatus(payload.status),
        confirmationUrl: payload.confirmation?.confirmation_url || null,
        rawPayload: payload,
      };
    },

    async getPayment(externalId) {
      logger.debug({ externalId }, 'Checking YooKassa payment status');

      const payload = await request(
        `/payments/${externalId}`,
        {
          method: 'GET',
        },
        'Не удалось проверить оплату. Попробуйте ещё раз немного позже.'
      );

      return {
        externalId: payload.id,
        status: mapYooKassaStatus(payload.status),
        rawPayload: payload,
      };
    },

    mapStatus: mapYooKassaStatus,
  };
}

module.exports = {
  createYooKassaProvider,
  mapYooKassaStatus,
};
