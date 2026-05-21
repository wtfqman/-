const messages = require('../../config/messages');
const { catalogMenuKeyboard, mainMenuKeyboard } = require('../keyboards/mainMenu.keyboard');
const { wrapHandler } = require('../middlewares/error.middleware');
const { menuScenes, setMenuState } = require('../navigation/menuState');
const { checkPayment } = require('./catalog.handler');

function getPaymentIdFromStartPayload(ctx) {
  const payload = ctx.startPayload || ctx.message?.text?.split(/\s+/)[1] || '';
  const match = /^payment_(\d+)$/.exec(payload);
  return match ? Number(match[1]) : null;
}

async function showStart(ctx, services) {
  if (ctx.callbackQuery) await ctx.answerCbQuery();
  await ctx.reply(messages.welcomeMessage, mainMenuKeyboard(ctx.state.isAdmin));

  const categories = await services.catalogService.listCategories();
  await setMenuState(ctx, services, menuScenes.root, {
    categories: categories.map((category) => ({
      id: category.id,
      title: category.title,
    })),
  });

  if (categories.length === 0) {
    await ctx.reply(messages.emptyCatalog);
    return;
  }

  await ctx.reply('Выберите категорию в меню снизу:', catalogMenuKeyboard(categories, ctx.state.isAdmin));
}

function registerStartHandlers(bot, services) {
  bot.start(
    wrapHandler(async (ctx) => {
      const paymentId = getPaymentIdFromStartPayload(ctx);
      if (paymentId) {
        await ctx.reply('Проверяю оплату...');
        await checkPayment(ctx, services, paymentId);
        return;
      }

      await showStart(ctx, services);
    })
  );
  bot.hears('Каталог', wrapHandler((ctx) => showStart(ctx, services)));
  bot.action('catalog:root', wrapHandler((ctx) => showStart(ctx, services)));
}

module.exports = {
  registerStartHandlers,
  showStart,
};
