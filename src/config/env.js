const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config();

function splitCsv(value) {
  if (!value) return [];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function readInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value)) {
    throw new Error(`${name} must be an integer`);
  }
  return value;
}

function readBool(name, fallback = false) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;

  const value = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(value)) return true;
  if (['0', 'false', 'no', 'off'].includes(value)) return false;

  throw new Error(`${name} must be a boolean`);
}

function readFirstEnv(...names) {
  for (const name of names) {
    const value = process.env[name];
    if (value !== undefined && value !== '') return value;
  }

  return '';
}

function normalizeStorageMode(value) {
  const mode = (value || 'mixed').toLowerCase();
  if (!['telegram', 'local', 'mixed'].includes(mode)) {
    throw new Error('STORAGE_MODE must be one of: telegram, local, mixed');
  }
  return mode;
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  botToken: process.env.BOT_TOKEN || '',
  telegram: {
    startupRetryAttempts: readInt('TELEGRAM_STARTUP_RETRY_ATTEMPTS', 0),
    startupRetryInitialDelayMs: readInt('TELEGRAM_STARTUP_RETRY_INITIAL_DELAY_MS', 3000),
    startupRetryTimeoutMs: readInt('TELEGRAM_STARTUP_RETRY_TIMEOUT_MS', 15000),
  },
  databaseUrl: process.env.DATABASE_URL || 'file:./dev.db',
  adminTelegramIds: splitCsv(process.env.TELEGRAM_ADMIN_IDS),
  contactUsername: process.env.CONTACT_USERNAME || '',
  contactUrl: process.env.CONTACT_URL || '',
  welcomeMessage:
    process.env.WELCOME_MESSAGE ||
    'Добро пожаловать! Здесь можно выбрать и купить готовые подборки фото.',
  yookassa: {
    shopId: readFirstEnv('YOO_KASSA_SHOP_ID', 'YOOKASSA_SHOP_ID'),
    secretKey: readFirstEnv('YOO_KASSA_SECRET_KEY', 'YOOKASSA_SECRET_KEY'),
    returnUrl: readFirstEnv('YOO_KASSA_RETURN_URL', 'YOOKASSA_RETURN_URL'),
    brandName: readFirstEnv('YOO_KASSA_BRAND_NAME', 'YOOKASSA_BRAND_NAME') || 'AirBubbles',
    receipt: {
      vatCode: readInt('YOO_KASSA_RECEIPT_VAT_CODE', readInt('YOOKASSA_RECEIPT_VAT_CODE', 1)),
      paymentMode:
        readFirstEnv('YOO_KASSA_RECEIPT_PAYMENT_MODE', 'YOOKASSA_RECEIPT_PAYMENT_MODE') ||
        'full_payment',
      paymentSubject:
        readFirstEnv('YOO_KASSA_RECEIPT_PAYMENT_SUBJECT', 'YOOKASSA_RECEIPT_PAYMENT_SUBJECT') ||
        'service',
      measure:
        readFirstEnv('YOO_KASSA_RECEIPT_MEASURE', 'YOOKASSA_RECEIPT_MEASURE') || 'piece',
      timezone: readInt('YOO_KASSA_RECEIPT_TIMEZONE', readInt('YOOKASSA_RECEIPT_TIMEZONE', 2)),
    },
    webhookEnabled: readBool(
      'YOO_KASSA_WEBHOOK_ENABLED',
      readBool('YOOKASSA_WEBHOOK_ENABLED', false)
    ),
    webhookPort: readInt(
      'YOO_KASSA_WEBHOOK_PORT',
      readInt('YOOKASSA_WEBHOOK_PORT', readInt('WEBHOOK_PORT', 3000))
    ),
    webhookPath:
      readFirstEnv('YOO_KASSA_WEBHOOK_PATH', 'YOOKASSA_WEBHOOK_PATH', 'WEBHOOK_PATH') ||
      '/webhooks/yookassa',
    autoCheck: {
      enabled: readBool('YOO_KASSA_AUTO_CHECK_ENABLED', true),
      intervalMs: readInt('YOO_KASSA_AUTO_CHECK_INTERVAL_MS', 10000),
      batchSize: readInt('YOO_KASSA_AUTO_CHECK_BATCH_SIZE', 20),
      deliveryRetryLimit: readInt('YOO_KASSA_DELIVERY_RETRY_LIMIT', 5),
    },
  },
  storageMode: normalizeStorageMode(process.env.STORAGE_MODE),
  localStoragePath: path.resolve(process.env.LOCAL_STORAGE_PATH || './storage'),
  logLevel: process.env.LOG_LEVEL || 'info',
};

function assertRuntimeEnv() {
  if (!env.botToken) {
    throw new Error('BOT_TOKEN is required');
  }
}

function isYooKassaConfigured() {
  return Boolean(env.yookassa.shopId && env.yookassa.secretKey);
}

function isYooKassaWebhookEnabled() {
  return isYooKassaConfigured() && env.yookassa.webhookEnabled;
}

function ensureYooKassaReturnUrl(returnUrl) {
  if (!env.yookassa.returnUrl && returnUrl) {
    env.yookassa.returnUrl = returnUrl;
  }

  return env.yookassa.returnUrl;
}

module.exports = {
  env,
  assertRuntimeEnv,
  isYooKassaConfigured,
  isYooKassaWebhookEnabled,
  ensureYooKassaReturnUrl,
};
