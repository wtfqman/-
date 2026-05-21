const { normalizeTelegramId } = require('../utils/validation');

function parseData(data) {
  if (!data) return {};
  try {
    return JSON.parse(data);
  } catch (_error) {
    return {};
  }
}

function createSessionRepository(prisma) {
  return {
    async get(telegramId) {
      const session = await prisma.userSession.findUnique({
        where: { telegramId: normalizeTelegramId(telegramId) },
      });

      if (!session) return null;

      return {
        ...session,
        data: parseData(session.data),
      };
    },

    set(telegramId, scene, data = {}) {
      return prisma.userSession.upsert({
        where: { telegramId: normalizeTelegramId(telegramId) },
        update: {
          scene,
          data: JSON.stringify(data),
        },
        create: {
          telegramId: normalizeTelegramId(telegramId),
          scene,
          data: JSON.stringify(data),
        },
      });
    },

    clear(telegramId) {
      return prisma.userSession.upsert({
        where: { telegramId: normalizeTelegramId(telegramId) },
        update: {
          scene: null,
          data: null,
        },
        create: {
          telegramId: normalizeTelegramId(telegramId),
          scene: null,
          data: null,
        },
      });
    },
  };
}

module.exports = {
  createSessionRepository,
};
