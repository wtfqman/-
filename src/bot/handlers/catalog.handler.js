const {
  bundleMenuKeyboard,
  categoryBundlesMenuKeyboard,
  categoryMenuKeyboard,
  paymentMenuKeyboard,
  purchasesMenuKeyboard,
} = require('../keyboards/mainMenu.keyboard');
const { paymentKeyboard: paymentInlineKeyboard } = require('../keyboards/catalog.keyboard');
const { wrapHandler } = require('../middlewares/error.middleware');
const { menuScenes, setMenuState } = require('../navigation/menuState');
const { formatPrice, truncate } = require('../../utils/text');
const {
  displayBundleTitle,
  formatPhotoCount,
  getBundlePhotoCount,
} = require('../../utils/catalogDisplay');
const { createLogger } = require('../../utils/logger');

const logger = createLogger('catalog-handler');

function buildBundleText(bundle, alreadyPurchased) {
  const statusLine = alreadyPurchased
    ? '\n\nВы уже покупали эту подборку. Можно получить её повторно.'
    : '';
  const fullPhotoCount = getBundlePhotoCount(bundle);
  const previewLimit = Number.isInteger(bundle.previewLimit) ? bundle.previewLimit : 10;
  const previewCount = Math.min(previewLimit, 10, fullPhotoCount);

  return truncate(
    [
      `Подборка: ${displayBundleTitle(bundle.title)}`,
      `Категория: ${bundle.category.title}`,
      `Полная подборка: ${formatPhotoCount(fullPhotoCount)}`,
      `Для ознакомления показано: ${previewCount} из ${fullPhotoCount} фото`,
      `Цена: ${formatPrice(bundle.priceAmount, bundle.currency)}`,
      statusLine,
    ].join('\n')
  );
}

async function sendPreviews(ctx, services, bundle) {
  try {
    const sentCount = await services.bundleDeliveryService.sendBundlePreview(ctx, bundle);
    if (sentCount === 0) {
      await ctx.reply(
        'Preview-фото не удалось отправить: Telegram не принял file_id. Напишите владельцу, пожалуйста.'
      );
    }
  } catch (error) {
    logger.warn({ error, bundleId: bundle.id }, 'Failed to send bundle preview group');
    await ctx.reply(
      'Preview-фото не удалось отправить. Оригиналы до оплаты не выдаются, попробуйте позже или напишите владельцу.'
    );
  }
}

async function showCategory(ctx, services, categoryId) {
  const { category, bundles } = await services.catalogService.listBundlesByCategory(categoryId);
  await setMenuState(ctx, services, menuScenes.category, {
    categoryId: category.id,
    bundles: bundles.map((bundle) => ({
      id: bundle.id,
      title: displayBundleTitle(bundle.title),
    })),
  });

  if (bundles.length === 0) {
    await ctx.reply(
      'В этой категории пока нет активных подборок.',
      categoryMenuKeyboard(ctx.state.isAdmin)
    );
    return;
  }

  const bundleLines = bundles
    .map(
      (bundle, index) =>
        `${index + 1}. ${displayBundleTitle(bundle.title)} — ${formatPhotoCount(
          getBundlePhotoCount(bundle)
        )}, ${formatPrice(bundle.priceAmount, bundle.currency)}`
    )
    .join('\n');

  await ctx.reply(
    `Категория: ${category.title}\n\n${bundleLines}\n\nВыберите подборку в меню ниже.`,
    categoryBundlesMenuKeyboard(bundles, ctx.state.isAdmin)
  );
}

async function showBundle(ctx, services, bundleId) {
  const bundle = await services.catalogService.getActiveBundle(bundleId);
  const purchase = await services.catalogService.getPurchase(ctx.state.dbUser.id, bundle.id);
  const alreadyPurchased = purchase?.status === 'ACTIVE';

  await setMenuState(ctx, services, menuScenes.bundle, {
    bundleId: bundle.id,
    categoryId: bundle.categoryId,
  });

  await ctx.reply(
    buildBundleText(bundle, alreadyPurchased),
    bundleMenuKeyboard(alreadyPurchased, ctx.state.isAdmin)
  );
  await sendPreviews(ctx, services, bundle);
}

async function createPaymentForBundle(ctx, services, bundleId) {
  const bundle = await services.catalogService.getActiveBundle(bundleId);
  const purchase = await services.catalogService.getPurchase(ctx.state.dbUser.id, bundle.id);

  if (purchase?.status !== 'ACTIVE' && !ctx.state.dbUser.receiptEmail) {
    await setMenuState(ctx, services, menuScenes.paymentEmail, {
      bundleId: bundle.id,
      categoryId: bundle.categoryId,
    });
    await ctx.reply(
      'Для оплаты нужен email: ЮKassa отправит на него фискальный чек. Отправьте email одним сообщением.',
      paymentMenuKeyboard(ctx.state.isAdmin)
    );
    return;
  }

  const result = await services.paymentService.createPayment(ctx.state.dbUser, bundleId);

  if (result.alreadyPurchased) {
    await setMenuState(ctx, services, menuScenes.bundle, {
      bundleId: result.bundle.id,
      categoryId: result.bundle.categoryId,
    });
    if (result.isNewSuccess) {
      await ctx.reply(
        'Оплата подтверждена. Отправляю подборку.',
        purchasesMenuKeyboard(ctx.state.isAdmin)
      );
      await services.deliveryService.deliverPurchase(
        ctx.telegram,
        ctx.chat.id,
        result.purchase.id,
        {
          expectedUserId: ctx.state.dbUser.id,
        }
      );
      return;
    }

    await ctx.reply(
      'Эта подборка уже куплена. Её можно скачать повторно.',
      bundleMenuKeyboard(true, ctx.state.isAdmin)
    );
    return;
  }

  await setMenuState(ctx, services, menuScenes.payment, {
    paymentId: result.payment.id,
    bundleId: result.bundle.id,
    categoryId: result.bundle.categoryId,
  });

  await ctx.reply(
    [
      result.reused
        ? `У вас уже есть незавершённый платёж для подборки "${displayBundleTitle(result.bundle.title)}".`
        : `Платёж создан для подборки "${displayBundleTitle(result.bundle.title)}".`,
      result.payment.confirmationUrl
        ? `Ссылка на оплату:\n${result.payment.confirmationUrl}`
        : 'Ссылка на оплату пока не получена.',
      '',
      'После оплаты можно просто вернуться в бот. Я сам проверю платёж в ЮKassa и отправлю подборку после подтверждения.',
    ].join('\n'),
    result.payment.confirmationUrl
      ? paymentInlineKeyboard(result.payment)
      : paymentMenuKeyboard(ctx.state.isAdmin)
  );

  if (result.payment.confirmationUrl) {
    await ctx.reply(
      'Проверка оплаты идёт автоматически. Обычно подтверждение занимает до минуты.',
      paymentMenuKeyboard(ctx.state.isAdmin)
    );
  }
}

async function checkPayment(ctx, services, paymentId) {
  const result = await services.paymentService.checkPaymentStatus(paymentId, {
    expectedUserId: ctx.state.dbUser.id,
  });

  if (result.purchase && result.payment.status === 'SUCCEEDED') {
    if (Number(result.purchase.userId) !== Number(ctx.state.dbUser.id)) {
      await ctx.reply('Этот платёж принадлежит другому пользователю.');
      return;
    }

    if (result.isNewSuccess) {
      await setMenuState(ctx, services, menuScenes.purchases);
      await ctx.reply(
        'Оплата подтверждена. Отправляю подборку.',
        purchasesMenuKeyboard(ctx.state.isAdmin)
      );
      await services.deliveryService.deliverPurchase(
        ctx.telegram,
        ctx.chat.id,
        result.purchase.id,
        {
          expectedUserId: ctx.state.dbUser.id,
        }
      );
      return;
    }

    await setMenuState(ctx, services, menuScenes.bundle, {
      bundleId: result.purchase.bundleId,
      categoryId: result.purchase.bundle.categoryId,
    });
    await ctx.reply(
      'Эта оплата уже была обработана. Подборка доступна для повторного скачивания.',
      bundleMenuKeyboard(true, ctx.state.isAdmin)
    );
    return;
  }

  const isFinalFailure = ['CANCELED', 'FAILED'].includes(result.payment.status);
  await setMenuState(ctx, services, isFinalFailure ? menuScenes.bundle : menuScenes.payment, {
    paymentId: result.payment.id,
    bundleId: result.payment.bundleId,
    categoryId: result.payment.bundle?.categoryId,
  });
  await ctx.reply(
    result.payment.status === 'CANCELED'
      ? 'Оплата отменена. Можно создать новый платёж для этой подборки.'
      : 'Платёж пока не подтверждён. Я продолжу проверять его автоматически.',
    isFinalFailure
      ? bundleMenuKeyboard(false, ctx.state.isAdmin)
      : paymentMenuKeyboard(ctx.state.isAdmin)
  );
}

function registerCatalogHandlers(bot, services) {
  bot.action(
    /^catalog:category:(\d+)$/,
    wrapHandler(async (ctx) => {
      await ctx.answerCbQuery();
      await showCategory(ctx, services, Number(ctx.match[1]));
    })
  );

  bot.action(
    /^catalog:bundle:(\d+)$/,
    wrapHandler(async (ctx) => {
      await ctx.answerCbQuery();
      await showBundle(ctx, services, Number(ctx.match[1]));
    })
  );

  bot.action(
    /^payment:create:(\d+)$/,
    wrapHandler(async (ctx) => {
      await ctx.answerCbQuery();
      await createPaymentForBundle(ctx, services, Number(ctx.match[1]));
    })
  );

  bot.action(
    /^payment:check:(\d+)$/,
    wrapHandler(async (ctx) => {
      await ctx.answerCbQuery('Проверка идёт автоматически, кнопка больше не нужна.');
    })
  );
}

module.exports = {
  checkPayment,
  createPaymentForBundle,
  registerCatalogHandlers,
  sendPreviews,
  showBundle,
  showCategory,
};
