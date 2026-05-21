const prisma = require('../src/prisma/client');
const { catalog } = require('../src/config/catalog');
const { createBundleRepository } = require('../src/repositories/bundle.repository');
const { normalizeCatalogBlock } = require('../src/utils/catalogImport');
const { getBundlePhotoCount } = require('../src/utils/catalogDisplay');

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertSameArray(label, actual, expected) {
  assert(
    actual.length === expected.length,
    `${label}: expected ${expected.length}, got ${actual.length}`
  );

  expected.forEach((value, index) => {
    assert(actual[index] === value, `${label}[${index}] mismatch`);
  });
}

function validateSourceCatalog() {
  const normalizedBySlug = new Map();

  catalog.forEach((bundle, index) => {
    const normalized = normalizeCatalogBlock(bundle, index);
    normalizedBySlug.set(normalized.slug, normalized);

    assert(bundle.id === normalized.slug, `${bundle.id}: id must be used as slug`);
    assert(bundle.previewLimit === 10, `${bundle.id}: previewLimit must be 10`);
    assert(bundle.previewFileIds.length > 0, `${bundle.id}: previewFileIds must not be empty`);
    assert(
      bundle.deliveryPhotoFileIds.length === bundle.totalPhotos,
      `${bundle.id}: deliveryPhotoFileIds must match totalPhotos`
    );

    const previewIds = new Set(bundle.previewFileIds);
    const mixedFileId = bundle.deliveryPhotoFileIds.find((fileId) => previewIds.has(fileId));
    assert(!mixedFileId, `${bundle.id}: preview and delivery file_id sets must not overlap`);
  });

  assert(normalizedBySlug.size === catalog.length, 'Catalog bundle ids must be unique');
  return normalizedBySlug;
}

async function validateDatabaseBlocks(normalizedBySlug) {
  const expectedSlugs = [...normalizedBySlug.keys()];
  const bundles = await prisma.bundle.findMany({
    where: { slug: { in: expectedSlugs } },
    include: {
      category: true,
      previews: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
      deliveryPhotos: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
      delivery: true,
    },
  });

  const bundleBySlug = new Map(bundles.map((bundle) => [bundle.slug, bundle]));
  assert(bundleBySlug.size === expectedSlugs.length, 'Unexpected database bundle count');

  for (const slug of expectedSlugs) {
    const expected = normalizedBySlug.get(slug);
    const actual = bundleBySlug.get(slug);

    assert(actual, `Missing database bundle ${slug}`);
    assert(actual.category.slug === expected.categorySlug, `${slug}: categoryKey mismatch`);
    assert(actual.title === expected.title, `${slug}: title mismatch`);
    assert(actual.priceAmount === expected.priceAmount, `${slug}: price mismatch`);
    assert(actual.isActive === true, `${slug}: isActive must be true`);
    assert((actual.delivery?.archiveFileId || null) === null, `${slug}: archive must be null`);
    assert(actual.previews.length > 0, `${slug}: DB previewFileIds must not be empty`);
    assert(
      actual.deliveryPhotos.length === expected.totalPhotos,
      `${slug}: DB deliveryPhotoFileIds must match totalPhotos`
    );

    assertSameArray(
      `${slug}.previewFileIds`,
      actual.previews.map((preview) => preview.fileId),
      expected.previews.map((preview) => preview.fileId)
    );
    assertSameArray(
      `${slug}.deliveryPhotoFileIds`,
      actual.deliveryPhotos.map((photo) => photo.fileId),
      expected.deliveryPhotos.map((photo) => photo.fileId)
    );
  }
}

async function validateCategoryListCounts(normalizedBySlug) {
  const bundleRepository = createBundleRepository(prisma);
  const categories = await prisma.category.findMany({
    where: {
      slug: {
        in: [...new Set([...normalizedBySlug.values()].map((block) => block.categorySlug))],
      },
    },
  });

  for (const category of categories) {
    const bundles = await bundleRepository.listActiveByCategory(category.id);

    for (const bundle of bundles) {
      const expected = normalizedBySlug.get(bundle.slug);
      if (!expected) continue;

      const actualCount = getBundlePhotoCount(bundle);
      assert(
        actualCount === expected.totalPhotos,
        `${bundle.slug}: category list photo count must be ${expected.totalPhotos}, got ${actualCount}`
      );
    }
  }
}

async function main() {
  const normalizedBySlug = validateSourceCatalog();
  await validateDatabaseBlocks(normalizedBySlug);
  await validateCategoryListCounts(normalizedBySlug);

  console.log(`Catalog validation passed: ${catalog.length} bundles`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
