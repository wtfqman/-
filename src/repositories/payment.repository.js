function createPaymentRepository(prisma) {
  const MINUTE_MS = 60 * 1000;
  const HOUR_MS = 60 * MINUTE_MS;
  const DAY_MS = 24 * HOUR_MS;

  const paymentDetailsInclude = {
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
    purchase: true,
  };

  return {
    createPending(data) {
      return prisma.payment.create({ data });
    },

    update(id, data) {
      return prisma.payment.update({
        where: { id: Number(id) },
        data,
      });
    },

    findById(id) {
      return prisma.payment.findUnique({
        where: { id: Number(id) },
        include: paymentDetailsInclude,
      });
    },

    findByExternalId(externalId) {
      return prisma.payment.findUnique({
        where: { externalId },
        include: paymentDetailsInclude,
      });
    },

    findLatestForUserAndBundle(userId, bundleId, statuses = null) {
      return prisma.payment.findFirst({
        where: {
          userId: Number(userId),
          bundleId: Number(bundleId),
          ...(statuses ? { status: { in: statuses } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        include: paymentDetailsInclude,
      });
    },

    listPendingForAutoCheck(limit = 20, options = {}) {
      const now = options.now || new Date();
      const minIntervalMs = Number.isInteger(options.minIntervalMs)
        ? Math.max(options.minIntervalMs, 1000)
        : 10000;
      const timestamp = now.getTime();
      const freshAgeMs = 15 * MINUTE_MS;
      const warmAgeMs = HOUR_MS;
      const staleAgeMs = DAY_MS;

      const freshCreatedAfter = new Date(timestamp - freshAgeMs);
      const warmCreatedAfter = new Date(timestamp - warmAgeMs);
      const staleCreatedAfter = new Date(timestamp - staleAgeMs);

      const freshUpdatedBefore = new Date(timestamp - minIntervalMs);
      const warmUpdatedBefore = new Date(timestamp - Math.max(minIntervalMs, MINUTE_MS));
      const staleUpdatedBefore = new Date(timestamp - Math.max(minIntervalMs, 5 * MINUTE_MS));
      const oldUpdatedBefore = new Date(timestamp - Math.max(minIntervalMs, 30 * MINUTE_MS));

      return prisma.payment.findMany({
        take: limit,
        where: {
          externalId: { not: null },
          processedAt: null,
          status: { in: ['PENDING', 'WAITING_FOR_CAPTURE'] },
          OR: [
            {
              createdAt: { gte: freshCreatedAfter },
              updatedAt: { lte: freshUpdatedBefore },
            },
            {
              createdAt: { lt: freshCreatedAfter, gte: warmCreatedAfter },
              updatedAt: { lte: warmUpdatedBefore },
            },
            {
              createdAt: { lt: warmCreatedAfter, gte: staleCreatedAfter },
              updatedAt: { lte: staleUpdatedBefore },
            },
            {
              createdAt: { lt: staleCreatedAfter },
              updatedAt: { lte: oldUpdatedBefore },
            },
          ],
        },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        include: paymentDetailsInclude,
      });
    },

    listPaidUndelivered(limit = 20, maxDeliveryAttempts = 5) {
      return prisma.payment.findMany({
        take: limit,
        where: {
          status: 'SUCCEEDED',
          processedAt: { not: null },
          deliveredAt: null,
          purchase: {
            is: {
              status: 'ACTIVE',
              deliveryAttempts: { lt: maxDeliveryAttempts },
            },
          },
        },
        orderBy: [{ processedAt: 'asc' }, { id: 'asc' }],
        include: paymentDetailsInclude,
      });
    },

    listRecent(limit = 10) {
      return prisma.payment.findMany({
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: true,
          bundle: {
            include: {
              category: true,
            },
          },
        },
      });
    },
  };
}

module.exports = {
  createPaymentRepository,
};
