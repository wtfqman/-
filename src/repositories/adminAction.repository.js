function createAdminActionRepository(prisma) {
  return {
    create({ adminUserId, action, entityType, entityId, payload }) {
      return prisma.adminActionLog.create({
        data: {
          adminUserId: adminUserId || null,
          action,
          entityType: entityType || null,
          entityId: entityId || null,
          payload: payload ? JSON.stringify(payload) : null,
        },
      });
    },
  };
}

module.exports = {
  createAdminActionRepository,
};
