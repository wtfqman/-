function createPurchaseRepository(prisma) {
  return {
    findByUserAndBundle(userId, bundleId) {
      return prisma.purchase.findUnique({
        where: {
          userId_bundleId: {
            userId: Number(userId),
            bundleId: Number(bundleId),
          },
        },
        include: {
          bundle: {
            include: {
              category: true,
              delivery: true,
              deliveryPhotos: {
                orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
              },
            },
          },
        },
      });
    },

    findById(id) {
      return prisma.purchase.findUnique({
        where: { id: Number(id) },
        include: {
          user: true,
          bundle: {
            include: {
              category: true,
              delivery: true,
              deliveryPhotos: {
                orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
              },
            },
          },
          payment: true,
        },
      });
    },

    listByUser(userId) {
      return prisma.purchase.findMany({
        where: {
          userId: Number(userId),
          status: 'ACTIVE',
        },
        orderBy: { createdAt: 'desc' },
        include: {
          bundle: {
            include: {
              category: true,
              delivery: true,
              deliveryPhotos: {
                orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
              },
            },
          },
        },
      });
    },

    listRecent(limit = 10) {
      return prisma.purchase.findMany({
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: true,
          bundle: true,
          payment: true,
        },
      });
    },

    async markDelivered(id) {
      const deliveredAt = new Date();
      const purchase = await prisma.purchase.update({
        where: { id: Number(id) },
        data: {
          deliveredAt,
          deliveryAttempts: { increment: 1 },
        },
      });

      if (purchase.paymentId) {
        await prisma.payment.update({
          where: { id: purchase.paymentId },
          data: { deliveredAt },
        });
      }

      return purchase;
    },

    incrementDeliveryAttempts(id) {
      return prisma.purchase.update({
        where: { id: Number(id) },
        data: {
          deliveryAttempts: { increment: 1 },
        },
      });
    },
  };
}

module.exports = {
  createPurchaseRepository,
};
