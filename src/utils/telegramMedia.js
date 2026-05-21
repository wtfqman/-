const { isTodoFileId } = require('./validation');
const { createLogger } = require('./logger');

const TELEGRAM_MEDIA_GROUP_LIMIT = 10;
const logger = createLogger('telegram-media');

function chunkItems(items, size = TELEGRAM_MEDIA_GROUP_LIMIT) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function normalizePhotoItems(photos) {
  return (photos || []).filter((photo) => photo.fileId && !isTodoFileId(photo.fileId));
}

function buildPhotoMediaGroup(photos, caption) {
  return photos.map((photo, index) => ({
    type: 'photo',
    media: photo.fileId,
    caption: index === 0 ? photo.caption || caption || undefined : photo.caption || undefined,
  }));
}

async function sendPhotoGroups(telegram, chatId, photos, options = {}) {
  const normalizedPhotos = normalizePhotoItems(photos);
  const groups = chunkItems(normalizedPhotos);
  const captionState = {
    sent: false,
  };
  let sentCount = 0;

  for (const [groupIndex, group] of groups.entries()) {
    const caption = groupIndex === 0 ? options.caption : undefined;
    sentCount += await sendPhotoGroupSafely(telegram, chatId, group, {
      caption,
      captionState,
      context: options.context,
    });
  }

  return sentCount;
}

async function sendPhotoGroupSafely(telegram, chatId, photos, options = {}) {
  if (photos.length === 0) return 0;

  if (photos.length === 1) {
    return sendSinglePhotoSafely(telegram, chatId, photos[0], options);
  }

  const caption = options.captionState?.sent ? undefined : options.caption;

  try {
    await telegram.sendMediaGroup(chatId, buildPhotoMediaGroup(photos, caption));
    if (caption) options.captionState.sent = true;
    return photos.length;
  } catch (error) {
    logger.warn(
      {
        error,
        chatId,
        photoCount: photos.length,
        firstFileId: photos[0]?.fileId,
        lastFileId: photos[photos.length - 1]?.fileId,
        context: options.context,
      },
      'Telegram media group failed, splitting chunk'
    );

    const middle = Math.ceil(photos.length / 2);
    const left = photos.slice(0, middle);
    const right = photos.slice(middle);

    const sentLeft = await sendPhotoGroupSafely(telegram, chatId, left, options);
    const sentRight = await sendPhotoGroupSafely(telegram, chatId, right, options);
    return sentLeft + sentRight;
  }
}

async function sendSinglePhotoSafely(telegram, chatId, photo, options = {}) {
  const caption = options.captionState?.sent ? undefined : photo.caption || options.caption || undefined;

  try {
    await telegram.sendPhoto(chatId, photo.fileId, { caption });
    if (caption) options.captionState.sent = true;
    return 1;
  } catch (error) {
    logger.warn(
      {
        error,
        chatId,
        fileId: photo.fileId,
        context: options.context,
      },
      'Telegram photo file_id failed, skipping photo'
    );
    return 0;
  }
}

module.exports = {
  TELEGRAM_MEDIA_GROUP_LIMIT,
  buildPhotoMediaGroup,
  chunkItems,
  normalizePhotoItems,
  sendPhotoGroupSafely,
  sendPhotoGroups,
  sendSinglePhotoSafely,
};
