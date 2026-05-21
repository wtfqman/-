const { Telegraf } = require('telegraf');
const { env } = require('../src/config/env');
const { catalogSeed } = require('../data/catalogSeed');
const { normalizeCatalogBlock } = require('../src/utils/catalogImport');

async function verifyFile(bot, fileId) {
  try {
    await bot.telegram.getFile(fileId);
    return null;
  } catch (error) {
    return {
      fileId,
      message: error.message,
      code: error.code,
    };
  }
}

async function verifyBlock(bot, block, index) {
  const normalized = normalizeCatalogBlock(block, index);
  const invalidPreviews = [];
  const invalidDeliveryPhotos = [];

  for (const preview of normalized.previews) {
    const error = await verifyFile(bot, preview.fileId);
    if (error) invalidPreviews.push(error);
  }

  for (const photo of normalized.deliveryPhotos) {
    const error = await verifyFile(bot, photo.fileId);
    if (error) invalidDeliveryPhotos.push(error);
  }

  return {
    slug: normalized.slug,
    previewCount: normalized.previews.length,
    deliveryPhotoCount: normalized.deliveryPhotos.length,
    invalidPreviews,
    invalidDeliveryPhotos,
  };
}

async function main() {
  if (!env.botToken) {
    throw new Error('BOT_TOKEN is required');
  }

  const bot = new Telegraf(env.botToken);
  const results = [];

  for (const [index, block] of catalogSeed.entries()) {
    const result = await verifyBlock(bot, block, index);
    results.push(result);
    console.log(
      `${result.slug}: preview ${result.previewCount - result.invalidPreviews.length}/${result.previewCount}, delivery ${result.deliveryPhotoCount - result.invalidDeliveryPhotos.length}/${result.deliveryPhotoCount}`
    );
  }

  const invalid = results
    .map((result) => ({
      slug: result.slug,
      invalidPreviews: result.invalidPreviews,
      invalidDeliveryPhotos: result.invalidDeliveryPhotos,
    }))
    .filter((result) => result.invalidPreviews.length || result.invalidDeliveryPhotos.length);

  if (invalid.length > 0) {
    console.log(JSON.stringify({ invalid }, null, 2));
    process.exitCode = 1;
    return;
  }

  console.log('All Telegram file_id values are accepted by this bot.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
