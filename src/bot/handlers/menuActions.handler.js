const { menuButtons } = require('../keyboards/mainMenu.keyboard');
const { wrapHandler } = require('../middlewares/error.middleware');
const { getMenuState, isAdminScene, menuScenes, setMenuState } = require('../navigation/menuState');
const { createPaymentForBundle, showBundle, showCategory } = require('./catalog.handler');
const { showStart } = require('./start.handler');
const { normalizeEmail } = require('../../utils/validation');

function findMenuItem(items = [], text) {
  const normalizedText = String(text || '').trim().toLowerCase();
  return items.find((item) => String(item.title || '').trim().toLowerCase() === normalizedText);
}

async function showStartFromButton(ctx, services) {
  await showStart(ctx, services);
}

async function showFallbackCatalogMessage(ctx, services, text) {
  await ctx.reply(text);
  await showStart(ctx, services);
}

function registerMenuActionHandlers(bot, services) {
  bot.hears(menuButtons.main, wrapHandler((ctx) => showStartFromButton(ctx, services)));

  bot.hears(
    menuButtons.back,
    wrapHandler(async (ctx) => {
      const rawState = await services.sessionRepository.get(ctx.from.id);
      if (isAdminScene(rawState?.scene)) {
        await services.sessionRepository.clear(ctx.from.id);
        await showStartFromButton(ctx, services);
        return;
      }

      const state = await getMenuState(ctx, services);

      if (state?.scene === menuScenes.bundle && state.data?.categoryId) {
        await showCategory(ctx, services, state.data.categoryId);
        return;
      }

      if (state?.scene === menuScenes.payment && state.data?.bundleId) {
        await showBundle(ctx, services, state.data.bundleId);
        return;
      }

      await showStartFromButton(ctx, services);
    })
  );

  bot.hears(
    menuButtons.buy,
    wrapHandler(async (ctx) => {
      const state = await getMenuState(ctx, services);
      if (state?.scene !== menuScenes.bundle || !state.data?.bundleId) {
        await showFallbackCatalogMessage(
          ctx,
          services,
          'Сначала откройте подборку в каталоге, которую хотите купить.'
        );
        return;
      }

      await createPaymentForBundle(ctx, services, state.data.bundleId);
    })
  );

  bot.hears(
    menuButtons.getAgain,
    wrapHandler(async (ctx) => {
      const state = await getMenuState(ctx, services);
      if (state?.scene !== menuScenes.bundle || !state.data?.bundleId) {
        await showFallbackCatalogMessage(
          ctx,
          services,
          'Сначала откройте купленную подборку в каталоге или в разделе покупок.'
        );
        return;
      }

      const purchase = await services.catalogService.getPurchase(
        ctx.state.dbUser.id,
        state.data.bundleId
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

  bot.hears(
    'Проверить оплату',
    wrapHandler(async (ctx) => {
      await ctx.reply(
        'Кнопка проверки больше не нужна: бот сам сверяет оплату с ЮKassa и отправит подборку после подтверждения.'
      );
    })
  );

  bot.on(
    'text',
    wrapHandler(async (ctx, next) => {
      const text = ctx.message?.text?.trim();
      const adminDirectButtons = [
        menuButtons.admin,
        menuButtons.adminLegacy,
        menuButtons.adminPayments,
        menuButtons.adminPurchases,
      ];
      if (!text || text.startsWith('/') || adminDirectButtons.includes(text)) return next();

      const state = await getMenuState(ctx, services);

      if (state?.scene === menuScenes.paymentEmail && state.data?.bundleId) {
        const email = normalizeEmail(text);
        ctx.state.dbUser = await services.userService.updateReceiptEmail(
          ctx.state.dbUser.id,
          email
        );
        await ctx.reply('Email для чека сохранён. Создаю ссылку на оплату.');
        await createPaymentForBundle(ctx, services, state.data.bundleId);
        return;
      }

      if (state?.scene === menuScenes.root) {
        const category = findMenuItem(state.data?.categories, text);
        if (category) {
          await showCategory(ctx, services, category.id);
          return;
        }
      }

      if (state?.scene === menuScenes.category) {
        const bundle = findMenuItem(state.data?.bundles, text);
        if (bundle) {
          await showBundle(ctx, services, bundle.id);
          return;
        }
      }

      if (state?.scene === menuScenes.purchases) {
        const purchaseItem = findMenuItem(state.data?.purchases, text);
        if (purchaseItem) {
          const purchase = await services.orderService.getPurchaseById(purchaseItem.id);
          if (!purchase || purchase.userId !== ctx.state.dbUser.id) {
            await ctx.reply('Эта покупка принадлежит другому пользователю.');
            return;
          }

          await services.deliveryService.deliverPurchase(ctx.telegram, ctx.chat.id, purchase.id, {
            expectedUserId: ctx.state.dbUser.id,
            finalMessage: '✅ Подборка отправлена полностью.',
          });
          return;
        }
      }

      return next();
    })
  );
}

module.exports = {
  registerMenuActionHandlers,
};
