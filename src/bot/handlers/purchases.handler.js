const { wrapHandler } = require('../middlewares/error.middleware');
const { purchaseListMenuKeyboard, purchasesMenuKeyboard } = require('../keyboards/mainMenu.keyboard');
const { menuScenes, setMenuState } = require('../navigation/menuState');
const {
  displayBundleTitle,
  formatPhotoCount,
  getBundlePhotoCount,
} = require('../../utils/catalogDisplay');
const { formatPrice } = require('../../utils/text');

function registerPurchasesHandlers(bot, services) {
  bot.hears(
    'Мои покупки',
    wrapHandler(async (ctx) => {
      const purchases = await services.orderService.listUserPurchases(ctx.state.dbUser.id);
      await setMenuState(ctx, services, menuScenes.purchases, {
        purchases: purchases.map((purchase) => ({
          id: purchase.id,
          title: displayBundleTitle(purchase.bundle.title),
        })),
      });

      if (purchases.length === 0) {
        await ctx.reply('У вас пока нет покупок.', purchasesMenuKeyboard(ctx.state.isAdmin));
        return;
      }

      const text = purchases
        .map(
          (purchase, index) =>
            `${index + 1}. ${displayBundleTitle(purchase.bundle.title)} — ${formatPhotoCount(
              getBundlePhotoCount(purchase.bundle)
            )}, ${formatPrice(
              purchase.bundle.priceAmount,
              purchase.bundle.currency
            )}`
        )
        .join('\n');

      await ctx.reply(
        `Ваши покупки:\n${text}\n\nВыберите подборку в меню снизу, чтобы получить её повторно.`,
        purchaseListMenuKeyboard(purchases, ctx.state.isAdmin)
      );
    })
  );

  bot.action(
    /^purchase:deliver:(\d+)$/,
    wrapHandler(async (ctx) => {
      await ctx.answerCbQuery();
      const purchase = await services.orderService.getPurchaseById(Number(ctx.match[1]));
      if (!purchase || purchase.userId !== ctx.state.dbUser.id) {
        await ctx.reply('Эта покупка принадлежит другому пользователю.');
        return;
      }
      await services.deliveryService.deliverPurchase(ctx.telegram, ctx.chat.id, purchase.id, {
        expectedUserId: ctx.state.dbUser.id,
        finalMessage: '✅ Подборка отправлена полностью.',
      });
      await setMenuState(ctx, services, menuScenes.purchases);
    })
  );

  bot.action(
    /^purchase:bundle:(\d+)$/,
    wrapHandler(async (ctx) => {
      await ctx.answerCbQuery();
      const purchase = await services.catalogService.getPurchase(
        ctx.state.dbUser.id,
        Number(ctx.match[1])
      );

      if (!purchase || purchase.status !== 'ACTIVE') {
        await ctx.reply('Покупка не найдена. Откройте подборку и оформите оплату.');
        return;
      }

      await services.deliveryService.deliverPurchase(ctx.telegram, ctx.chat.id, purchase.id, {
        expectedUserId: ctx.state.dbUser.id,
        finalMessage: '✅ Подборка отправлена полностью.',
      });
      await setMenuState(ctx, services, menuScenes.purchases);
    })
  );
}

module.exports = {
  registerPurchasesHandlers,
};
