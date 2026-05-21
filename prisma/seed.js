const { PrismaClient } = require('@prisma/client');
const { catalogSeed } = require('../data/catalogSeed');
const { catalogCategories } = require('../src/config/catalogCategories');
const { groupCatalogBlocks } = require('../src/utils/catalogImport');

const prisma = new PrismaClient();

const legacyCategorySlugs = [
  'detskie-nabory',
  'vzroslye-nabory',
  'vypiska',
  '8-marta-23-fevralya',
  '14-fevralya',
  'fotozony',
  'kids',
  'holiday-23feb-8mar',
];

async function removeDemoBundles() {
  await prisma.bundle.deleteMany({
    where: {
      OR: [
        { title: { contains: ': demo' } },
        { title: { contains: 'Тестовая' } },
        { previews: { some: { fileId: { startsWith: 'TODO_' } } } },
        { previews: { some: { fileId: { startsWith: 'DEMO_' } } } },
        { previews: { some: { fileId: { startsWith: 'PASTE_' } } } },
        { delivery: { is: { archiveFileId: { startsWith: 'TODO_' } } } },
        { delivery: { is: { archiveFileId: { startsWith: 'DEMO_' } } } },
        { delivery: { is: { archiveFileId: { startsWith: 'PASTE_' } } } },
      ],
    },
  });
}

async function disableLegacyCategories() {
  await prisma.category.updateMany({
    where: { slug: { in: legacyCategorySlugs } },
    data: { isActive: false },
  });
}

async function upsertCategory(categoryInput) {
  const legacySlugs = categoryInput.legacySlugs || [];
  const existing =
    (await prisma.category.findUnique({ where: { slug: categoryInput.slug } })) ||
    (legacySlugs.length > 0
      ? await prisma.category.findFirst({ where: { slug: { in: legacySlugs } } })
      : null);

  const data = {
    title: categoryInput.title,
    sortOrder: categoryInput.sortOrder,
    isActive: true,
  };

  if (existing) {
    return prisma.category.update({
      where: { id: existing.id },
      data: {
        ...data,
        slug: categoryInput.slug,
      },
    });
  }

  return prisma.category.create({
    data: {
      slug: categoryInput.slug,
      ...data,
    },
  });
}

async function upsertBundle(category, bundleInput) {
  const legacySlugs = [
    bundleInput.legacySlug,
    ...(Array.isArray(bundleInput.legacySlugs) ? bundleInput.legacySlugs : []),
  ].filter(Boolean);
  const existingBundle =
    (await prisma.bundle.findUnique({ where: { slug: bundleInput.slug } })) ||
    (legacySlugs.length > 0
      ? await prisma.bundle.findFirst({ where: { slug: { in: legacySlugs } } })
      : null);

  const bundleData = {
    categoryId: category.id,
    slug: bundleInput.slug,
    title: bundleInput.title,
    description: bundleInput.description,
    priceAmount: bundleInput.priceAmount,
    currency: bundleInput.currency,
    isActive: bundleInput.isActive,
    sortOrder: bundleInput.sortOrder,
  };

  const bundle = existingBundle
    ? await prisma.bundle.update({
        where: { id: existingBundle.id },
        data: bundleData,
      })
    : await prisma.bundle.create({
        data: bundleData,
      });

  await prisma.$transaction([
    prisma.bundlePreview.deleteMany({ where: { bundleId: bundle.id } }),
    prisma.bundlePreview.createMany({
      data: bundleInput.previews.map((preview) => ({
        bundleId: bundle.id,
        ...preview,
      })),
    }),
    prisma.bundleDeliveryPhoto.deleteMany({ where: { bundleId: bundle.id } }),
    prisma.bundleDeliveryPhoto.createMany({
      data: bundleInput.deliveryPhotos.map((photo) => ({
        bundleId: bundle.id,
        ...photo,
      })),
    }),
    prisma.bundleDelivery.upsert({
      where: { bundleId: bundle.id },
      update: bundleInput.delivery,
      create: {
        bundleId: bundle.id,
        ...bundleInput.delivery,
      },
    }),
  ]);

  return bundle;
}

async function main() {
  await removeDemoBundles();
  await disableLegacyCategories();

  const importedCategories = groupCatalogBlocks(catalogSeed);

  for (const category of catalogCategories) {
    const savedCategory = await upsertCategory(category);

    const importedCategory = importedCategories.find((item) => item.slug === category.slug);
    for (const bundle of importedCategory?.bundles || []) {
      await upsertBundle(savedCategory, bundle);
    }
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
    console.log('Seed completed');
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
