const { AppError } = require('../utils/errors');
const { isTodoFileId } = require('../utils/validation');
const { createLogger } = require('../utils/logger');
const { displayBundleTitle } = require('../utils/catalogDisplay');

const logger = createLogger('bundle-delivery-service');
const TELEGRAM_MEDIA_GROUP_LIMIT = 10;
const DEFAULT_RETRY_DELAY_MS = 400;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function chunkMedia(fileIds, size = TELEGRAM_MEDIA_GROUP_LIMIT) {
  const chunks = [];
  const safeSize =
    Number.isInteger(size) && size > 0
      ? Math.min(size, TELEGRAM_MEDIA_GROUP_LIMIT)
      : TELEGRAM_MEDIA_GROUP_LIMIT;

  for (let index = 0; index < fileIds.length; index += safeSize) {
    chunks.push(fileIds.slice(index, index + safeSize));
  }

  return chunks;
}

function toTarget(ctxOrTarget) {
  return {
    telegram: ctxOrTarget.telegram,
    chatId: ctxOrTarget.chat?.id || ctxOrTarget.chatId,
    reply: ctxOrTarget.reply ? ctxOrTarget.reply.bind(ctxOrTarget) : null,
  };
}

function extractFileIds(items) {
  return (items || [])
    .map((item) => (typeof item === 'string' ? item : item?.fileId))
    .filter((fileId) => fileId && !isTodoFileId(fileId));
}

function getPreviewFileIds(bundle) {
  return extractFileIds(bundle.previewFileIds || bundle.previews);
}

function getDeliveryFileIds(bundle) {
  return extractFileIds(bundle.deliveryPhotoFileIds || bundle.deliveryPhotos);
}

function buildMediaGroup(fileIds, caption) {
  return fileIds.map((fileId, index) => ({
    type: 'photo',
    media: fileId,
    caption: index === 0 ? caption : undefined,
  }));
}

async function sendSinglePhoto(target, fileId, caption) {
  await target.telegram.sendPhoto(target.chatId, fileId, caption ? { caption } : undefined);
  return 1;
}

async function sendChunk(target, chunk, caption) {
  if (chunk.length === 0) return 0;
  if (chunk.length === 1) return sendSinglePhoto(target, chunk[0], caption);

  await target.telegram.sendMediaGroup(target.chatId, buildMediaGroup(chunk, caption));
  return chunk.length;
}

async function sendChunkWithRetry(target, chunk, options) {
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;

  try {
    return await sendChunk(target, chunk, options.caption);
  } catch (error) {
    logger.warn(
      {
        error,
        bundleId: options.bundleId,
        mode: options.mode,
        chunkIndex: options.chunkIndex,
        photoCount: chunk.length,
        firstFileId: chunk[0],
        lastFileId: chunk[chunk.length - 1],
      },
      'Telegram media chunk failed, retrying once'
    );

    await sleep(retryDelayMs);

    try {
      return await sendChunk(target, chunk, options.caption);
    } catch (retryError) {
      logger.error(
        {
          error: retryError,
          bundleId: options.bundleId,
          mode: options.mode,
          chunkIndex: options.chunkIndex,
          photoCount: chunk.length,
          firstFileId: chunk[0],
          lastFileId: chunk[chunk.length - 1],
        },
        'Telegram media chunk failed after retry'
      );
      throw retryError;
    }
  }
}

async function sendTargetMessage(target, message, meta = {}) {
  if (!message) return;

  if (target.reply) {
    await target.reply(message).catch((replyError) => {
      logger.error({ replyError, ...meta }, 'Failed to send bundle delivery message');
    });
    return;
  }

  await target.telegram.sendMessage(target.chatId, message).catch((replyError) => {
    logger.error({ replyError, ...meta }, 'Failed to send bundle delivery message');
  });
}

async function sendPhotoBundleByFileIds(ctxOrTarget, fileIds, options = {}) {
  const target = toTarget(ctxOrTarget);
  const normalizedFileIds = extractFileIds(fileIds);
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const mode = options.mode || 'paid';

  if (!target.telegram || !target.chatId) {
    throw new AppError('Telegram delivery target is invalid', {
      code: 'DELIVERY_TARGET_INVALID',
      userMessage: 'Не удалось определить чат для отправки подборки.',
    });
  }

  if (normalizedFileIds.length === 0) {
    throw new AppError('Photo bundle file ids are missing', {
      code: 'PHOTO_BUNDLE_FILE_IDS_MISSING',
      userMessage: 'Фото для этой подборки пока не добавлены. Напишите владельцу, пожалуйста.',
    });
  }

  const chunks = chunkMedia(normalizedFileIds, TELEGRAM_MEDIA_GROUP_LIMIT);
  let sentCount = 0;

  try {
    for (const [index, chunk] of chunks.entries()) {
      sentCount += await sendChunkWithRetry(target, chunk, {
        bundleId: options.bundleId,
        mode,
        chunkIndex: index,
        caption: index === 0 ? options.caption : undefined,
        retryDelayMs,
      });

      if (index < chunks.length - 1) {
        await sleep(retryDelayMs);
      }
    }
  } catch (error) {
    logger.error(
      {
        error,
        bundleId: options.bundleId,
        mode,
        chatId: target.chatId,
        sentCount,
        expectedCount: normalizedFileIds.length,
      },
      'Photo bundle delivery failed'
    );

    await sendTargetMessage(
      target,
      options.errorMessage ||
        'Оплата прошла успешно, но при отправке произошла ошибка. Попробуйте открыть раздел «Мои покупки» и скачать подборку повторно.',
      { bundleId: options.bundleId, mode }
    );

    throw error;
  }

  await sendTargetMessage(target, options.finalMessage, { bundleId: options.bundleId, mode });

  logger.info(
    {
      bundleId: options.bundleId,
      mode,
      chatId: target.chatId,
      sentCount,
      expectedCount: normalizedFileIds.length,
      chunkCount: chunks.length,
    },
    'Photo bundle sent completely'
  );

  return sentCount;
}

function createBundleDeliveryService({ bundleRepository, retryDelayMs = DEFAULT_RETRY_DELAY_MS }) {
  async function getBundleById(bundleId) {
    const bundle = await bundleRepository.findById(bundleId);
    if (!bundle) {
      throw new AppError('Bundle not found', {
        code: 'BUNDLE_NOT_FOUND',
        userMessage: 'Подборка не найдена.',
      });
    }
    return bundle;
  }

  async function sendBundlePreview(ctx, bundle) {
    const target = toTarget(ctx);
    const previewLimit = Number.isInteger(bundle.previewLimit) ? bundle.previewLimit : 10;
    const fileIds = getPreviewFileIds(bundle).slice(0, Math.min(previewLimit, 10));

    if (fileIds.length === 0) {
      throw new AppError('Bundle preview photos are missing', {
        code: 'BUNDLE_PREVIEWS_MISSING',
        userMessage: 'Preview-фото пока не добавлены. Оригиналы до оплаты не выдаются.',
      });
    }

    const chunks = chunkMedia(fileIds, 10);
    let sentCount = 0;

    for (const [index, chunk] of chunks.entries()) {
      sentCount += await sendChunkWithRetry(target, chunk, {
        bundleId: bundle.id,
        mode: 'preview',
        chunkIndex: index,
        caption: undefined,
        retryDelayMs,
      });
    }

    return sentCount;
  }

  async function sendPaidBundle(ctxOrTarget, bundle, options = {}) {
    const fileIds = getDeliveryFileIds(bundle);

    if (fileIds.length === 0) {
      throw new AppError('Bundle delivery photos are missing', {
        code: 'DELIVERY_PHOTOS_MISSING',
        userMessage: 'Фото для этой подборки пока не добавлены. Напишите владельцу, пожалуйста.',
      });
    }

    return sendPhotoBundleByFileIds(ctxOrTarget, fileIds, {
      bundleId: bundle.id,
      mode: 'paid',
      caption: `Подборка: ${displayBundleTitle(bundle.title)}`,
      finalMessage:
        options.finalMessage || '✅ Оплата прошла успешно. Подборка отправлена полностью.',
      retryDelayMs,
    });
  }

  return {
    getBundleById,
    sendBundlePreview,
    sendPaidBundle,
    sendPhotoBundleByFileIds,
    chunkMedia,
  };
}

module.exports = {
  TELEGRAM_MEDIA_GROUP_LIMIT,
  chunkMedia,
  sendPhotoBundleByFileIds,
  createBundleDeliveryService,
};
