const { findCatalogCategory } = require('../config/catalogCategories');
const {
  parseRubToKopecks,
  requireFileId,
  requireText,
  slugify,
  validateTelegramFileIds,
} = require('./validation');
const { resolveLocalArchivePath } = require('./storage');

function normalizeDeliveryArchiveFileId(value, label) {
  if (value === undefined || value === null || value === '') return null;
  return requireFileId(value, label);
}

function assertSeparatedFileIdSets(slug, previews, deliveryPhotos) {
  const previewIds = new Set(previews.map((preview) => preview.fileId));
  const mixedFileId = deliveryPhotos.find((photo) => previewIds.has(photo.fileId));

  if (mixedFileId) {
    throw new Error(
      `Bundle "${slug}" mixes previewFileIds and deliveryPhotoFileIds: ${mixedFileId.fileId}`
    );
  }
}

function normalizeCatalogKey(value, label) {
  const key = requireText(value, label, { max: 160 }).trim().toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(key)) {
    throw new Error(`${label} must contain only latin letters, digits, "_" or "-": ${key}`);
  }
  return key;
}

function normalizeCatalogBlock(block, index = 0) {
  const slug = normalizeCatalogKey(block.slug || block.id, `catalogSeed[${index}].id`);
  const categorySlug = normalizeCatalogKey(
    block.categorySlug || block.categoryKey,
    `catalogSeed[${index}].categoryKey`
  );
  const title = requireText(block.title || slug, `catalogSeed[${index}].title`, { max: 160 });
  const description = requireText(block.description || title, `catalogSeed[${index}].description`, {
    max: 2000,
  });
  const priceAmount = parseRubToKopecks(block.priceRub ?? 1300);
  const deliveryArchiveFileId = normalizeDeliveryArchiveFileId(
    block.deliveryArchiveFileId,
    `catalogSeed[${index}].deliveryArchiveFileId`
  );
  const delivery = block.delivery && typeof block.delivery === 'object' ? block.delivery : {};

  if (deliveryArchiveFileId && delivery.localPath) {
    throw new Error(`Use either deliveryArchiveFileId or delivery.localPath for "${slug}", not both`);
  }

  if (delivery.localPath) {
    resolveLocalArchivePath(
      requireText(delivery.localPath, `catalogSeed[${index}].delivery.localPath`, { max: 1000 })
    );
  }

  const previews = validateTelegramFileIds(block.previewFileIds, `${slug}.previewFileIds`);
  const deliveryPhotos = validateTelegramFileIds(
    block.deliveryPhotoFileIds,
    `${slug}.deliveryPhotoFileIds`
  );

  assertSeparatedFileIdSets(slug, previews, deliveryPhotos);

  if (Number.isInteger(block.totalPhotos) && deliveryPhotos.length !== block.totalPhotos) {
    throw new Error(
      `Bundle "${slug}" totalPhotos=${block.totalPhotos}, but deliveryPhotoFileIds has ${deliveryPhotos.length}`
    );
  }

  const legacySlugs = [
    block.legacySlug,
    ...(Array.isArray(block.legacySlugs) ? block.legacySlugs : []),
    slugify(slug),
  ]
    .filter(Boolean)
    .map((legacySlug) => String(legacySlug).trim())
    .filter((legacySlug, index, items) => legacySlug !== slug && items.indexOf(legacySlug) === index);

  return {
    slug,
    legacySlug: legacySlugs[0] || null,
    legacySlugs,
    categorySlug,
    title,
    shortTitle: block.shortTitle || title,
    totalPhotos: block.totalPhotos || deliveryPhotos.length,
    previewLimit: block.previewLimit || 10,
    archiveName: block.archiveName || slug,
    bundleName: block.bundleName || title,
    description,
    priceAmount,
    currency: block.currency || 'RUB',
    isActive: block.isActive ?? true,
    sortOrder: block.sortOrder ?? (index + 1) * 10,
    previews,
    deliveryPhotos,
    delivery: delivery.localPath
      ? {
          mode: 'LOCAL_PATH',
          archiveFileId: null,
          localPath: delivery.localPath,
        }
      : {
          mode: 'TELEGRAM_FILE_ID',
          archiveFileId: deliveryArchiveFileId,
          localPath: null,
        },
  };
}

function groupCatalogBlocks(blocks) {
  if (!Array.isArray(blocks)) {
    throw new Error('catalogSeed must be an array');
  }

  const grouped = new Map();
  const seenBlocks = new Set();

  blocks.forEach((block, index) => {
    const normalized = normalizeCatalogBlock(block, index);
    if (seenBlocks.has(normalized.slug)) {
      throw new Error(`Duplicate bundle slug "${normalized.slug}"`);
    }
    seenBlocks.add(normalized.slug);

    const categoryDefaults = findCatalogCategory(normalized.categorySlug);
    const category = grouped.get(normalized.categorySlug) || {
      slug: normalized.categorySlug,
      title: categoryDefaults?.title || normalized.categorySlug,
      sortOrder: categoryDefaults?.sortOrder || (grouped.size + 1) * 10,
      isActive: true,
      bundles: [],
    };

    category.bundles.push(normalized);
    grouped.set(normalized.categorySlug, category);
  });

  return Array.from(grouped.values());
}

module.exports = {
  groupCatalogBlocks,
  normalizeCatalogBlock,
};
