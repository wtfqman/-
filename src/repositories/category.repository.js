function createCategoryRepository(prisma) {
  const activeBundleCount = {
    _count: {
      select: {
        bundles: {
          where: { isActive: true },
        },
      },
    },
  };

  return {
    listActive() {
      return prisma.category.findMany({
        where: {
          isActive: true,
          bundles: {
            some: { isActive: true },
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        include: activeBundleCount,
      });
    },

    listVisibleForAdmin() {
      return prisma.category.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        include: activeBundleCount,
      });
    },

    listAll() {
      return prisma.category.findMany({
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        include: activeBundleCount,
      });
    },

    findById(id) {
      return prisma.category.findUnique({
        where: { id: Number(id) },
      });
    },

    findBySlug(slug) {
      return prisma.category.findUnique({
        where: { slug },
      });
    },

    create(data) {
      return prisma.category.create({ data });
    },

    update(id, data) {
      return prisma.category.update({
        where: { id: Number(id) },
        data,
      });
    },
  };
}

module.exports = {
  createCategoryRepository,
};
