const { createLogger } = require('../../utils/logger');

const logger = createLogger('user-middleware');

function createUserMiddleware({ userService }) {
  return async (ctx, next) => {
    if (!ctx.from) return next();

    try {
      ctx.state.dbUser = await userService.upsertFromTelegram(ctx.from);
      ctx.state.isAdmin = userService.isAdmin(ctx.state.dbUser);
    } catch (error) {
      logger.error({ error, telegramId: ctx.from.id }, 'Failed to upsert Telegram user');
      throw error;
    }

    return next();
  };
}

module.exports = {
  createUserMiddleware,
};
