const { isAppError } = require('../../utils/errors');
const { createLogger } = require('../../utils/logger');
const messages = require('../../config/messages');

const logger = createLogger('bot-error');

async function handleBotError(error, ctx) {
  logger.error(
    {
      error,
      updateType: ctx?.updateType,
      from: ctx?.from?.id,
      chat: ctx?.chat?.id,
    },
    'Bot handler failed'
  );

  const userMessage = isAppError(error) ? error.userMessage : messages.unexpectedError;

  try {
    if (ctx?.callbackQuery) {
      await ctx.answerCbQuery(userMessage, { show_alert: true }).catch(() => null);
    }

    if (ctx?.chat?.id) {
      await ctx.reply(userMessage).catch(() => null);
    }
  } catch (replyError) {
    logger.error({ replyError }, 'Failed to send error message');
  }
}

function wrapHandler(handler) {
  return async (ctx, next) => {
    try {
      return await handler(ctx, next);
    } catch (error) {
      return handleBotError(error, ctx);
    }
  };
}

module.exports = {
  handleBotError,
  wrapHandler,
};
