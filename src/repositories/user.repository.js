const { normalizeTelegramId } = require('../utils/validation');

function createUserRepository(prisma) {
  return {
    findByTelegramId(telegramId) {
      return prisma.user.findUnique({
        where: { telegramId: normalizeTelegramId(telegramId) },
      });
    },

    upsertFromTelegram(from, adminTelegramIds) {
      const telegramId = normalizeTelegramId(from.id);
      const role = adminTelegramIds.includes(String(from.id)) ? 'ADMIN' : 'USER';

      return prisma.user.upsert({
        where: { telegramId },
        update: {
          username: from.username || null,
          firstName: from.first_name || null,
          lastName: from.last_name || null,
          role,
        },
        create: {
          telegramId,
          username: from.username || null,
          firstName: from.first_name || null,
          lastName: from.last_name || null,
          role,
        },
      });
    },

    updateReceiptEmail(id, receiptEmail) {
      return prisma.user.update({
        where: { id: Number(id) },
        data: { receiptEmail },
      });
    },
  };
}

module.exports = {
  createUserRepository,
};
