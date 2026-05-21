function bundleInclude() {
  return {
    category: true,
    _count: {
      select: { deliveryPhotos: true },
    },
    previews: {
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    },
    deliveryPhotos: {
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    },
    delivery: true,
  };
}

function withDeliveryPhotoCount(bundle) {
  if (!bundle) return bundle;

  const deliveryPhotoCount = Number.isInteger(bundle._count?.deliveryPhotos)
    ? bundle._count.deliveryPhotos
    : bundle.deliveryPhotos?.length || 0;

  return {
    ...bundle,
    deliveryPhotoCount,
  };
}

function createBundleRepository(prisma) {
  return {
    async listActiveByCategory(categoryId) {
      const bundles = await prisma.bundle.findMany({
        where: {
          categoryId: Number(categoryId),
          isActive: true,
          category: { isActive: true },
        },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        include: {
          _count: {
            select: { deliveryPhotos: true },
          },
          deliveryPhotos: {
            select: { id: true },
          },
        },
      });
      return bundles.map(withDeliveryPhotoCount);
    },

    listAllByCategory(categoryId) {
      return prisma.bundle.findMany({
        where: { categoryId: Number(categoryId) },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        include: bundleInclude(),
      });
    },

    async findById(id) {
      const bundle = await prisma.bundle.findUnique({
        where: { id: Number(id) },
        include: bundleInclude(),
      });
      return withDeliveryPhotoCount(bundle);
    },

    async findActiveById(id) {
      const bundle = await prisma.bundle.findFirst({
        where: {
          id: Number(id),
          isActive: true,
          category: { isActive: true },
        },
        include: bundleInclude(),
      });
      return withDeliveryPhotoCount(bundle);
    },

    create(data) {
      return prisma.bundle.create({ data });
    },

    async update(id, data) {
      const bundle = await prisma.bundle.update({
        where: { id: Number(id) },
        data,
        include: bundleInclude(),
      });
      return withDeliveryPhotoCount(bundle);
    },

    addPreview(bundleId, fileId, caption = null) {
      return prisma.bundlePreview.create({
        data: {
          bundleId: Number(bundleId),
          fileId,
          caption,
          sortOrder: 100,
        },
      });
    },

    addDeliveryPhoto(bundleId, fileId, caption = null) {
      return prisma.bundleDeliveryPhoto.create({
        data: {
          bundleId: Number(bundleId),
          fileId,
          caption,
          sortOrder: 100,
        },
      });
    },

    upsertDelivery(bundleId, data) {
      return prisma.bundleDelivery.upsert({
        where: { bundleId: Number(bundleId) },
        update: data,
        create: {
          bundleId: Number(bundleId),
          ...data,
        },
      });
    },
  };
}

module.exports = {
  createBundleRepository,
};
