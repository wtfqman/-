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

function getNextSortOrder(items) {
  const maxSortOrder = (items || []).reduce(
    (max, item) => Math.max(max, Number(item.sortOrder) || 0),
    0
  );
  return maxSortOrder + 10;
}

function createBundleRepository(prisma) {
  async function findBundleById(id) {
    const bundle = await prisma.bundle.findUnique({
      where: { id: Number(id) },
      include: bundleInclude(),
    });
    return withDeliveryPhotoCount(bundle);
  }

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

    findById(id) {
      return findBundleById(id);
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

    async addPreview(bundleId, fileId, caption = null) {
      const lastPreview = await prisma.bundlePreview.findFirst({
        where: { bundleId: Number(bundleId) },
        orderBy: [{ sortOrder: 'desc' }, { id: 'desc' }],
      });

      return prisma.bundlePreview.create({
        data: {
          bundleId: Number(bundleId),
          fileId,
          caption,
          sortOrder: getNextSortOrder(lastPreview ? [lastPreview] : []),
        },
      });
    },

    async addDeliveryPhoto(bundleId, fileId, caption = null) {
      const lastDeliveryPhoto = await prisma.bundleDeliveryPhoto.findFirst({
        where: { bundleId: Number(bundleId) },
        orderBy: [{ sortOrder: 'desc' }, { id: 'desc' }],
      });

      return prisma.bundleDeliveryPhoto.create({
        data: {
          bundleId: Number(bundleId),
          fileId,
          caption,
          sortOrder: getNextSortOrder(lastDeliveryPhoto ? [lastDeliveryPhoto] : []),
        },
      });
    },

    async addPhotoPair(bundleId, previewFileId, deliveryPhotoFileId, caption = null) {
      const bundle = await findBundleById(bundleId);
      const previewSortOrder = getNextSortOrder(bundle?.previews);
      const deliverySortOrder = getNextSortOrder(bundle?.deliveryPhotos);

      const [preview, deliveryPhoto] = await prisma.$transaction([
        prisma.bundlePreview.create({
          data: {
            bundleId: Number(bundleId),
            fileId: previewFileId,
            caption,
            sortOrder: previewSortOrder,
          },
        }),
        prisma.bundleDeliveryPhoto.create({
          data: {
            bundleId: Number(bundleId),
            fileId: deliveryPhotoFileId,
            caption,
            sortOrder: deliverySortOrder,
          },
        }),
      ]);

      return { preview, deliveryPhoto };
    },

    async deletePhotoPairByNumber(bundleId, photoNumber) {
      const bundle = await findBundleById(bundleId);
      const index = Number(photoNumber) - 1;
      const preview = bundle?.previews?.[index] || null;
      const deliveryPhoto = bundle?.deliveryPhotos?.[index] || null;

      const operations = [];
      if (preview) {
        operations.push(prisma.bundlePreview.delete({ where: { id: preview.id } }));
      }
      if (deliveryPhoto) {
        operations.push(prisma.bundleDeliveryPhoto.delete({ where: { id: deliveryPhoto.id } }));
      }

      if (operations.length > 0) {
        await prisma.$transaction(operations);
      }

      return {
        preview,
        deliveryPhoto,
        previewCount: bundle?.previews?.length || 0,
        deliveryPhotoCount: bundle?.deliveryPhotos?.length || 0,
      };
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
