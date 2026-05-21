const {
  assertRuntimeEnv,
  ensureYooKassaReturnUrl,
  env,
  isYooKassaConfigured,
  isYooKassaWebhookEnabled,
} = require('./config/env');
const prisma = require('./prisma/client');
const { createLogger } = require('./utils/logger');
const { createBot } = require('./app');
const { createWebhookServer } = require('./services/webhookServer');
const { createPaymentMonitor } = require('./services/paymentMonitor');

const logger = createLogger('main');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout(promise, ms, code, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      const timeout = setTimeout(() => {
        const error = new Error(message);
        error.code = code;
        reject(error);
      }, ms);

      promise.finally(() => clearTimeout(timeout)).catch(() => null);
    }),
  ]);
}

function isNetworkStartupError(error) {
  return ['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'EAI_AGAIN', 'ENOTFOUND'].includes(
    error?.code
  );
}

function normalizeNonNegativeInt(value, fallback) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) return fallback;
  return number;
}

function normalizePositiveInt(value, fallback) {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) return fallback;
  return number;
}

function getPollingFailureMessage(error) {
  if (error?.code === 409) {
    return 'Telegram polling conflict: another bot instance is already running';
  }

  return 'Telegram polling failed';
}

async function connectTelegramWithRetry(bot, options = {}) {
  const configuredAttempts = normalizeNonNegativeInt(options.attempts, 0);
  const attempts = configuredAttempts === 0 ? Number.POSITIVE_INFINITY : configuredAttempts;
  const attemptsLabel = Number.isFinite(attempts) ? attempts : 'infinite';
  const initialDelayMs = normalizePositiveInt(options.initialDelayMs, 3000);
  const timeoutMs = normalizePositiveInt(options.timeoutMs, 15000);

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      bot.botInfo = await withTimeout(
        bot.telegram.getMe(),
        timeoutMs,
        'ETIMEDOUT',
        `Telegram getMe timed out after ${timeoutMs} ms`
      );
      await withTimeout(
        bot.telegram.deleteWebhook({ drop_pending_updates: false }),
        timeoutMs,
        'ETIMEDOUT',
        `Telegram deleteWebhook timed out after ${timeoutMs} ms`
      );
      if (attempt > 1) {
        logger.info({ attempt }, 'Telegram bot connected after retry');
      }
      return bot.botInfo;
    } catch (error) {
      if (!isNetworkStartupError(error) || attempt === attempts) {
        throw error;
      }

      const delayMs = Math.min(initialDelayMs * attempt, 60000);
      logger.warn(
        { error, attempt, attempts: attemptsLabel, retryInMs: delayMs },
        'Telegram connection failed, retrying'
      );
      await sleep(delayMs);
    }
  }
}

function startPolling(bot, onError) {
  const polling = bot.startPolling();
  polling.catch(onError);
  return polling;
}

async function main() {
  assertRuntimeEnv();

  const { bot, services } = createBot();
  let webhookServer = null;
  let paymentMonitor = null;

  let isShuttingDown = false;

  const botInfo = await connectTelegramWithRetry(bot, env.telegram);
  if (isYooKassaConfigured()) {
    const returnUrl = ensureYooKassaReturnUrl(`https://t.me/${botInfo.username}`);
    logger.info({ returnUrl }, 'YooKassa return URL configured');
  }

  webhookServer = isYooKassaWebhookEnabled()
    ? createWebhookServer({
        config: env.yookassa,
        paymentService: services.paymentService,
        deliveryService: services.deliveryService,
        bot,
      })
    : null;

  paymentMonitor = isYooKassaConfigured()
    ? createPaymentMonitor({
        bot,
        paymentRepository: services.paymentRepository,
        paymentService: services.paymentService,
        deliveryService: services.deliveryService,
        config: env.yookassa.autoCheck,
      })
    : null;

  startPolling(bot, async (error) => {
    if (isShuttingDown) return;
    logger.error({ error }, getPollingFailureMessage(error));
    if (webhookServer) webhookServer.close();
    if (paymentMonitor) paymentMonitor.close();
    await prisma.$disconnect().catch(() => null);
    process.exit(1);
  });

  if (paymentMonitor) paymentMonitor.start();

  if (webhookServer) {
    try {
      await webhookServer.start();
    } catch (error) {
      bot.stop('webhook-start-failed');
      throw error;
    }
  } else {
    const message = isYooKassaConfigured()
      ? 'YooKassa webhook server is disabled; payments are checked from the bot'
      : 'YooKassa is not configured, payments are disabled';
    logger.warn(null, message);
  }
  logger.info({ nodeEnv: env.nodeEnv, botUsername: botInfo.username }, 'Telegram bot started');

  const shutdown = async (signal) => {
    isShuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    if (webhookServer) webhookServer.close();
    if (paymentMonitor) paymentMonitor.close();
    bot.stop(signal);
    await prisma.$disconnect();
    process.exit(0);
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch(async (error) => {
  logger.error({ error }, 'Application failed to start');
  await prisma.$disconnect().catch(() => null);
  process.exit(1);
});
