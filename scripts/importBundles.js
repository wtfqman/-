const fs = require('node:fs');
const path = require('node:path');
const { Telegraf } = require('telegraf');
const prisma = require('../src/prisma/client');
const { env } = require('../src/config/env');
const { createLogger } = require('../src/utils/logger');
const { findCatalogCategory } = require('../src/config/catalogCategories');
const { groupCatalogBlocks } = require('../src/utils/catalogImport');
const { requireFileId, requireText, slugify, validateTelegramFileIds } = require('../src/utils/validation');
const { resolveLocalArchivePath } = require('../src/utils/storage');

const logger = createLogger('import-bundles');

function parseArgs(argv) {
  const filePath = argv[2];
  const verifyTelegram = argv.includes('--verify-telegram');

  if (!filePath) {
    throw new Error('Usage: npm run import:bundles -- ./data/bundles.json [--verify-telegram]');
  }

  return {
    filePath: path.resolve(process.cwd(), filePath),
    verifyTelegram,
  };
}

function readPayload(filePath) {
  if (filePath.endsWith('.js') || filePath.endsWith('.cjs')) {
    const payload = require(filePath);
    return payload.catalogSeed || payload.default || payload;
  }

  const content = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(content);
}

function normalizePayload(payload) {
  if (Array.isArray(payload)) {
    return { categories: groupCatalogBlocks(payload) };
  }

  if (Array.isArray(payload?.catalogSeed)) {
    return { categories: groupCatalogBlocks(payload.catalogSeed) };
  }

  if (payload && Array.isArray(payload.categories)) {
    return payload;
  }

  throw new Error('Import file must contain "categories", "catalogSeed", or a catalog array');
}

function assertRealFileId(fileId, label) {
  const value = requireFileId(fileId);
  if (value.startsWith('TODO_') || value.startsWith('DEMO_') || value.startsWith('PASTE_')) {
    throw new Error(`${label} must be a real Telegram file_id, got placeholder: ${value}`);
  }
  if (value.length < 10) {
    throw new Error(`${label} looks too short: ${value}`);
  }
  return value;
}

function assertFileIdArray(items, label) {
  return validateTelegramFileIds(items, label);
}

async function verifyTelegramFile(bot, fileId, label) {
  try {
    await bot.telegram.getFile(fileId);
  } catch (error) {
    logger.error({ error, fileId, label }, 'Telegram file_id verification failed');
    throw new Error(`${label} is not accepted by Telegram: ${fileId}`);
  }
}

function normalizePreviews(bundleInput, title) {
  if (bundleInput.previewFileIds !== undefined) {
    return assertFileIdArray(bundleInput.previewFileIds, `previewFileIds for "${title}"`);
  }

  const previews = bundleInput.previews || [];
  return assertFileIdArray(previews, `previews for "${title}"`);
}

function normalizeDeliveryPhotos(bundleInput, title) {
  const deliveryPhotoFileIds =
    bundleInput.deliveryPhotoFileIds ??
    bundleInput.deliveryPhotos ??
    bundleInput.delivery?.photoFileIds ??
    bundleInput.delivery?.deliveryPhotoFileIds;

  return assertFileIdArray(deliveryPhotoFileIds, `deliveryPhotoFileIds for "${title}"`);
}

function normalizeDelivery(bundleInput, title) {
  const delivery =
    bundleInput.delivery && typeof bundleInput.delivery === 'object' ? bundleInput.delivery : {};
  const rawArchiveFileId = bundleInput.deliveryArchiveFileId ?? delivery.archiveFileId ?? null;
  const deliveryArchiveFileId = rawArchiveFileId === '' ? null : rawArchiveFileId;

  if (deliveryArchiveFileId && delivery.localPath) {
    throw new Error(`Use either deliveryArchiveFileId or delivery.localPath for "${title}", not both`);
  }

  if (deliveryArchiveFileId) {
    return {
      mode: 'TELEGRAM_FILE_ID',
      archiveFileId: assertRealFileId(deliveryArchiveFileId, `deliveryArchiveFileId for "${title}"`),
      localPath: null,
    };
  }

  if (delivery.localPath) {
    const localPath = requireText(delivery.localPath, `delivery.localPath for "${title}"`, {
      max: 1000,
    });
    resolveLocalArchivePath(localPath);
    return {
      mode: 'LOCAL_PATH',
      archiveFileId: null,
      localPath,
    };
  }

  return {
    mode: 'TELEGRAM_FILE_ID',
    archiveFileId: null,
    localPath: null,
  };
}

async function findOrCreateCategory(categoryInput) {
  const slug = categoryInput.slug
    ? slugify(categoryInput.slug)
    : slugify(requireText(categoryInput.title, 'category.title', { max: 120 }));
  const defaults = findCatalogCategory(slug);
  const title = requireText(categoryInput.title || defaults?.title || slug, 'category.title', {
    max: 120,
  });

  return prisma.category.upsert({
    where: { slug },
    update: {
      title,
      description: categoryInput.description || null,
      isActive: categoryInput.isActive ?? true,
      sortOrder: categoryInput.sortOrder ?? 100,
    },
    create: {
      slug,
      title,
      description: categoryInput.description || null,
      isActive: categoryInput.isActive ?? true,
      sortOrder: categoryInput.sortOrder ?? 100,
    },
  });
}

async function findBundleForImport(categoryId, bundleInput) {
  if (bundleInput.id && Number.isInteger(Number(bundleInput.id))) {
    const bundle = await prisma.bundle.findUnique({
      where: { id: Number(bundleInput.id) },
    });
    if (!bundle) {
      throw new Error(`Bundle id=${bundleInput.id} not found`);
    }
    if (bundle.categoryId !== categoryId) {
      throw new Error(`Bundle id=${bundleInput.id} belongs to another category`);
    }
    return bundle;
  }

  const slugInput = bundleInput.slug || bundleInput.id;
  if (slugInput) {
    const slug = slugify(slugInput);
    const bundle = await prisma.bundle.findUnique({
      where: { slug },
    });
    if (bundle && bundle.categoryId !== categoryId) {
      throw new Error(`Bundle slug="${slug}" belongs to another category`);
    }
    if (bundle) return bundle;
  }

  const legacySlugs = [
    bundleInput.legacySlug,
    ...(Array.isArray(bundleInput.legacySlugs) ? bundleInput.legacySlugs : []),
  ].filter(Boolean);

  if (legacySlugs.length > 0) {
    const bundle = await prisma.bundle.findFirst({
      where: { slug: { in: legacySlugs.map((slug) => slugify(slug)) } },
    });
    if (bundle && bundle.categoryId !== categoryId) {
      throw new Error(`Legacy bundle slug belongs to another category`);
    }
    if (bundle) return bundle;
  }

  const title = requireText(bundleInput.title || bundleInput.slug, 'bundle.title', { max: 160 });
  const matches = await prisma.bundle.findMany({
    where: { categoryId, title },
  });

  if (matches.length > 1) {
    throw new Error(`Ambiguous bundle title "${title}" in category ${categoryId}. Use bundle.id.`);
  }

  return matches[0] || null;
}

async function upsertBundle(category, bundleInput, bot, verifyTelegram) {
  const title = requireText(bundleInput.title || bundleInput.slug, 'bundle.title', { max: 160 });
  const description = requireText(bundleInput.description || title, 'bundle.description', {
    max: 2000,
  });
  const priceRub = bundleInput.priceRub ?? 1300;
  const priceAmount = bundleInput.priceAmount ?? Math.round(Number(priceRub) * 100);
  if (!Number.isInteger(priceAmount) || priceAmount <= 0) {
    throw new Error(`Invalid priceRub for bundle "${title}"`);
  }

  const slug = bundleInput.slug || bundleInput.id ? slugify(bundleInput.slug || bundleInput.id) : null;
  const normalizedPreviews = normalizePreviews(bundleInput, title);
  const normalizedDeliveryPhotos = normalizeDeliveryPhotos(bundleInput, title);
  const delivery = normalizeDelivery(bundleInput, title);

  if (verifyTelegram) {
    for (const preview of normalizedPreviews) {
      await verifyTelegramFile(bot, preview.fileId, `preview for "${title}"`);
    }
    for (const photo of normalizedDeliveryPhotos) {
      await verifyTelegramFile(bot, photo.fileId, `delivery photo for "${title}"`);
    }
    if (delivery.archiveFileId) {
      await verifyTelegramFile(bot, delivery.archiveFileId, `archive for "${title}"`);
    }
  }

  const existingBundle = await findBundleForImport(category.id, bundleInput);
  const bundleData = {
    categoryId: category.id,
    slug,
    title,
    description,
    priceAmount,
    currency: bundleInput.currency || 'RUB',
    isActive: bundleInput.isActive ?? true,
    sortOrder: bundleInput.sortOrder ?? 100,
  };

  const bundle = existingBundle
    ? await prisma.bundle.update({ where: { id: existingBundle.id }, data: bundleData })
    : await prisma.bundle.create({ data: bundleData });

  await prisma.$transaction([
    prisma.bundlePreview.deleteMany({ where: { bundleId: bundle.id } }),
    prisma.bundlePreview.createMany({
      data: normalizedPreviews.map((preview) => ({
        bundleId: bundle.id,
        ...preview,
      })),
    }),
    prisma.bundleDeliveryPhoto.deleteMany({ where: { bundleId: bundle.id } }),
    prisma.bundleDeliveryPhoto.createMany({
      data: normalizedDeliveryPhotos.map((photo) => ({
        bundleId: bundle.id,
        ...photo,
      })),
    }),
    prisma.bundleDelivery.upsert({
      where: { bundleId: bundle.id },
      update: delivery,
      create: {
        bundleId: bundle.id,
        ...delivery,
      },
    }),
  ]);

  logger.info(
    {
      bundleId: bundle.id,
      categoryId: category.id,
      previewCount: normalizedPreviews.length,
      deliveryPhotoCount: normalizedDeliveryPhotos.length,
      deliveryMode: delivery.mode,
      hasArchive: Boolean(delivery.archiveFileId),
    },
    'Bundle imported'
  );
}

async function main() {
  const { filePath, verifyTelegram } = parseArgs(process.argv);
  const payload = normalizePayload(readPayload(filePath));
  const bot = verifyTelegram ? new Telegraf(env.botToken) : null;

  for (const categoryInput of payload.categories) {
    const category = await findOrCreateCategory(categoryInput);
    const bundles = categoryInput.bundles || [];
    if (!Array.isArray(bundles)) {
      throw new Error(`Category "${category.title}" bundles must be an array`);
    }

    for (const bundleInput of bundles) {
      await upsertBundle(category, bundleInput, bot, verifyTelegram);
    }
  }

  logger.info({ filePath }, 'Import completed');
}

main()
  .catch((error) => {
    logger.error({ error }, 'Import failed');
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
