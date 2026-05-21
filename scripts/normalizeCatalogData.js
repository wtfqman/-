const prisma = require('../src/prisma/client');
const { catalog, catalogCategories } = require('../src/config/catalog');

async function upsertCanonicalCategories() {
  const result = [];

  for (const category of catalogCategories) {
    const record = await prisma.category.upsert({
      where: { slug: category.key },
      update: {
        title: category.title,
        sortOrder: category.sortOrder,
        isActive: true,
      },
      create: {
        slug: category.key,
        title: category.title,
        sortOrder: category.sortOrder,
        isActive: true,
      },
    });

    result.push(record);
  }

  return result;
}

async function normalizeBundles(categories) {
  const categoriesBySlug = new Map(categories.map((category) => [category.slug, category]));
  const result = [];

  for (const [index, bundle] of catalog.entries()) {
    const category = categoriesBySlug.get(bundle.categoryKey);
    if (!category) continue;

    const existing = await prisma.bundle.findUnique({
      where: { slug: bundle.id },
      select: { id: true, categoryId: true },
    });

    if (!existing) continue;

    const updated = await prisma.bundle.update({
      where: { id: existing.id },
      data: {
        categoryId: category.id,
        title: bundle.title,
        description: bundle.title,
        priceAmount: bundle.priceRub * 100,
        currency: 'RUB',
        isActive: bundle.isActive,
        sortOrder: (index + 1) * 10,
      },
      select: {
        id: true,
        slug: true,
        title: true,
        categoryId: true,
        isActive: true,
      },
    });

    result.push(updated);
  }

  return result;
}

async function deactivateDuplicateCategories(canonicalSlugs) {
  return prisma.category.updateMany({
    where: {
      slug: {
        notIn: canonicalSlugs,
      },
    },
    data: {
      isActive: false,
    },
  });
}

async function main() {
  const canonicalCategories = await upsertCanonicalCategories();
  const canonicalSlugs = canonicalCategories.map((category) => category.slug);
  const normalizedBundles = await normalizeBundles(canonicalCategories);
  const deactivated = await deactivateDuplicateCategories(canonicalSlugs);

  const activeCategories = await prisma.category.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    include: {
      bundles: {
        where: { isActive: true },
        include: {
          deliveryPhotos: true,
        },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      },
    },
  });

  console.log(
    JSON.stringify(
      {
        canonicalCategories: canonicalCategories.map((category) => ({
          id: category.id,
          slug: category.slug,
          title: category.title,
          sortOrder: category.sortOrder,
          isActive: category.isActive,
        })),
        normalizedBundles: normalizedBundles.map((bundle) => ({
          id: bundle.id,
          slug: bundle.slug,
          title: bundle.title,
          categoryId: bundle.categoryId,
          isActive: bundle.isActive,
        })),
        deactivatedDuplicateCategories: deactivated.count,
        activeCatalog: activeCategories.map((category) => ({
          id: category.id,
          slug: category.slug,
          title: category.title,
          activeBundles: category.bundles.map((bundle) => ({
            id: bundle.id,
            slug: bundle.slug,
            title: bundle.title,
            photos: bundle.deliveryPhotos.length,
            priceAmount: bundle.priceAmount,
          })),
        })),
      },
      null,
      2
    )
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
