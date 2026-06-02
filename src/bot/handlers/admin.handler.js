const {
  adminMenuKeyboard,
  adminCategoriesKeyboard,
  adminCategoryBundlesKeyboard,
  adminBundleKeyboard,
  adminBundlePhotoEditorKeyboard,
  adminConfirmDeletePhotoKeyboard,
  getPhotoPageMeta,
} = require('../keyboards/admin.keyboard');
const { adminGlobalKeyboard, menuButtons } = require('../keyboards/mainMenu.keyboard');
const { wrapHandler } = require('../middlewares/error.middleware');
const { AppError } = require('../../utils/errors');
const {
  displayBundleTitle,
  formatPhotoCount,
  getBundlePhotoCount,
} = require('../../utils/catalogDisplay');
const { createLogger } = require('../../utils/logger');
const { formatPrice, mentionUser } = require('../../utils/text');

const ADMIN_MODE_SCENE = 'ADMIN_MENU';
const logger = createLogger('admin-handler');

function assertAdmin(ctx) {
  if (!ctx.state.isAdmin) {
    throw new AppError('Admin access denied', {
      code: 'ADMIN_ACCESS_DENIED',
      userMessage: 'У вас нет доступа к админ-разделу.',
    });
  }
}

async function setAdminMode(ctx, services) {
  if (!ctx.from?.id) return;
  await services.sessionRepository.set(ctx.from.id, ADMIN_MODE_SCENE);
}

async function isAdminMode(ctx, services) {
  if (!ctx.from?.id) return false;
  const session = await services.sessionRepository.get(ctx.from.id);
  return typeof session?.scene === 'string' && session.scene.startsWith('ADMIN_');
}

async function answerCallback(ctx) {
  if (ctx.callbackQuery) {
    ctx.answerCbQuery().catch((error) => {
      logger.warn({ error, from: ctx.from?.id }, 'Failed to answer admin callback');
    });
  }
}

async function replyOrEdit(ctx, text, keyboard) {
  if (ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, keyboard);
      return;
    } catch (error) {
      if (String(error.description || error.message || '').includes('message is not modified')) {
        return;
      }
      // Telegram rejects edits when the text is unchanged or the source message is unavailable.
    }
  }

  await ctx.reply(text, keyboard);
}

function getActiveBundleCount(category) {
  return category._count?.bundles || 0;
}

function getDeliveryLabel(bundle) {
  const deliveryPhotoCount = bundle.deliveryPhotos?.length || bundle.deliveryPhotoCount || 0;
  const labels = [];

  if (deliveryPhotoCount > 0) labels.push('deliveryPhotoFileIds');

  if (bundle.delivery?.mode === 'TELEGRAM_FILE_ID' && bundle.delivery.archiveFileId) {
    labels.push('Telegram archive file_id');
  }

  if (bundle.delivery?.mode === 'LOCAL_PATH' && bundle.delivery.localPath) {
    labels.push(`local: ${bundle.delivery.localPath}`);
  }

  return labels.length > 0 ? labels.join(' + ') : 'не настроена';
}

function buildBundleAdminText(bundle) {
  const deliveryPhotoCount = bundle.deliveryPhotos?.length || bundle.deliveryPhotoCount || 0;
  const lines = [
    'Подборка',
    `ID: ${bundle.id}`,
    `slug: ${bundle.slug || '-'}`,
    `Название: ${displayBundleTitle(bundle.title)}`,
    `Категория: ${bundle.category?.title || '-'}`,
    `Цена: ${formatPrice(bundle.priceAmount, bundle.currency)}`,
    `Статус: ${bundle.isActive ? 'активна' : 'выключена'}`,
    `Preview: ${bundle.previews?.length || 0}`,
    `Оригиналы после оплаты: ${deliveryPhotoCount}`,
    `Полная подборка: ${formatPhotoCount(getBundlePhotoCount(bundle))}`,
    `Выдача: ${getDeliveryLabel(bundle)}`,
  ];

  if (bundle.description) {
    lines.push('', 'Описание:', bundle.description);
  }

  return lines.join('\n');
}

function buildBundlePhotosText(bundle, page = 1) {
  const meta = getPhotoPageMeta(bundle, page);
  const previewCount = bundle.previews?.length || 0;
  const deliveryPhotoCount = bundle.deliveryPhotos?.length || 0;
  const lines = [
    `Фото подборки: ${displayBundleTitle(bundle.title)}`,
    `Preview с логотипом: ${previewCount}`,
    `Оригиналы без логотипа: ${deliveryPhotoCount}`,
  ];

  if (previewCount !== deliveryPhotoCount) {
    lines.push(
      '',
      'Внимание: количество preview и оригиналов отличается. Удаление по номеру уберёт то, что есть под этим номером в каждом списке.'
    );
  }

  if (meta.totalPhotos === 0) {
    lines.push('', 'Фото в подборке пока нет.');
    return lines.join('\n');
  }

  lines.push(
    '',
    `Страница ${meta.page}/${meta.totalPages}: фото ${meta.start + 1}-${meta.end}.`,
    'Нажмите номер, чтобы удалить это оформление из preview и оригиналов одновременно.'
  );

  return lines.join('\n');
}

async function sendAdminPreviewPage(ctx, bundle, page = 1) {
  const meta = getPhotoPageMeta(bundle, page);
  const previews = (bundle.previews || []).slice(meta.start, meta.end);
  if (previews.length === 0 || !ctx.chat?.id) return;

  if (previews.length === 1) {
    try {
      await ctx.telegram.sendPhoto(ctx.chat.id, previews[0].fileId, {
        caption: `Фото ${meta.start + 1}`,
      });
    } catch (error) {
      logger.warn({ error, bundleId: bundle.id, page: meta.page }, 'Failed to send admin preview');
      ctx.reply(
        'Не удалось показать preview этой страницы. Кнопки удаления всё равно работают по номерам.'
      ).catch((replyError) => {
        logger.warn({ replyError, bundleId: bundle.id, page: meta.page }, 'Failed to report admin preview error');
      });
    }
    return;
  }

  const media = previews.map((preview, index) => ({
    type: 'photo',
    media: preview.fileId,
    caption: `Фото ${meta.start + index + 1}`,
  }));

  try {
    await ctx.telegram.sendMediaGroup(ctx.chat.id, media);
  } catch (error) {
    logger.warn({ error, bundleId: bundle.id, page: meta.page }, 'Failed to send admin preview');
    ctx.reply(
      'Не удалось показать preview этой страницы. Кнопки удаления всё равно работают по номерам.'
    ).catch((replyError) => {
      logger.warn({ replyError, bundleId: bundle.id, page: meta.page }, 'Failed to report admin preview error');
    });
  }
}

function sendAdminPreviewPageInBackground(ctx, bundle, page = 1) {
  sendAdminPreviewPage(ctx, bundle, page).catch((error) => {
    logger.warn({ error, bundleId: bundle.id, page }, 'Admin preview background send failed');
  });
}

function buildCategoriesText(categories) {
  if (categories.length === 0) {
    return 'Активных категорий пока нет.';
  }

  return [
    'Категории:',
    '',
    ...categories.map(
      (category) => `${category.title} (${getActiveBundleCount(category)})`
    ),
    '',
    'Выберите категорию или добавьте подборку кнопкой рядом.',
  ].join('\n');
}

function buildAdminCategoryText(category, bundles) {
  const activeBundles = bundles.filter((bundle) => bundle.isActive);

  if (bundles.length === 0) {
    return [
      `Категория: ${category.title}`,
      '',
      'В категории пока нет подборок.',
    ].join('\n');
  }

  const bundleLines = bundles.map((bundle, index) => {
    const status = bundle.isActive ? '' : ' [выключена]';
    return `${index + 1}. ${displayBundleTitle(bundle.title)}${status} — ${formatPhotoCount(
      getBundlePhotoCount(bundle)
    )}, ${formatPrice(bundle.priceAmount, bundle.currency)}`;
  });

  return [
    `Категория: ${category.title}`,
    `Активных подборок: ${activeBundles.length}`,
    `Всего подборок: ${bundles.length}`,
    '',
    ...bundleLines,
    '',
    'Выберите подборку для управления.',
  ].join('\n');
}

async function showAdminMenu(ctx, services) {
  assertAdmin(ctx);
  await answerCallback(ctx);
  await setAdminMode(ctx, services);
  await ctx.reply('Админ-режим включён.', adminGlobalKeyboard());
  await ctx.reply('Выберите раздел:', adminMenuKeyboard());
}

async function showAdminCategories(ctx, services) {
  assertAdmin(ctx);
  await answerCallback(ctx);
  await setAdminMode(ctx, services);
  const categories = await services.adminService.listCategories();
  await replyOrEdit(ctx, buildCategoriesText(categories), adminCategoriesKeyboard(categories));
}

async function showAdminCategory(ctx, services, categoryId) {
  assertAdmin(ctx);
  await answerCallback(ctx);
  await setAdminMode(ctx, services);

  const category = await services.categoryRepository.findById(categoryId);
  if (!category || !category.isActive) {
    await replyOrEdit(
      ctx,
      'Категория выключена или не найдена. Откройте актуальный список категорий.',
      adminMenuKeyboard()
    );
    return;
  }

  const bundles = await services.bundleRepository.listAllByCategory(category.id);
  await replyOrEdit(
    ctx,
    buildAdminCategoryText(category, bundles),
    adminCategoryBundlesKeyboard(category, bundles)
  );
}

async function showAdminBundle(ctx, services, bundleId) {
  assertAdmin(ctx);
  await answerCallback(ctx);
  await setAdminMode(ctx, services);
  const bundle = await services.catalogService.getBundleForAdmin(bundleId);
  await replyOrEdit(ctx, buildBundleAdminText(bundle), adminBundleKeyboard(bundle));
}

async function showAdminBundlePhotos(ctx, services, bundleId, page = 1, options = {}) {
  assertAdmin(ctx);
  await answerCallback(ctx);
  await setAdminMode(ctx, services);
  const bundle = await services.catalogService.getBundleForAdmin(bundleId);
  const meta = getPhotoPageMeta(bundle, page);

  await replyOrEdit(
    ctx,
    buildBundlePhotosText(bundle, meta.page),
    adminBundlePhotoEditorKeyboard(bundle, meta.page)
  );

  if (options.sendPreviews !== false) {
    sendAdminPreviewPageInBackground(ctx, bundle, meta.page);
  }
}

async function showAdminPayments(ctx, services) {
  assertAdmin(ctx);
  await answerCallback(ctx);
  await setAdminMode(ctx, services);
  const payments = await services.adminService.listRecentPayments(10);

  if (payments.length === 0) {
    await replyOrEdit(ctx, 'Платежей пока нет.', adminMenuKeyboard());
    return;
  }

  const text = payments
    .map(
      (payment) =>
        `#${payment.id} ${payment.status} ${formatPrice(
          payment.amount,
          payment.currency
        )} | ${payment.bundle.category.title} / ${displayBundleTitle(
          payment.bundle.title
        )} | ${mentionUser(payment.user)}`
    )
    .join('\n');

  await replyOrEdit(ctx, `Последние оплаты:\n${text}`, adminMenuKeyboard());
}

async function showAdminPurchases(ctx, services) {
  assertAdmin(ctx);
  await answerCallback(ctx);
  await setAdminMode(ctx, services);
  const purchases = await services.adminService.listRecentPurchases(10);

  if (purchases.length === 0) {
    await replyOrEdit(ctx, 'Покупок пока нет.', adminMenuKeyboard());
    return;
  }

  const text = purchases
    .map(
      (purchase) =>
        `#${purchase.id} ${displayBundleTitle(purchase.bundle.title)} | ${mentionUser(
          purchase.user
        )} | payment #${purchase.paymentId || '-'}`
    )
    .join('\n');

  await replyOrEdit(ctx, `Последние покупки:\n${text}`, adminMenuKeyboard());
}

function registerAdminHandlers(bot, services) {
  bot.command('admin', wrapHandler((ctx) => showAdminMenu(ctx, services)));
  bot.hears(
    menuButtons.adminPurchases,
    wrapHandler(async (ctx, next) => {
      if (!(await isAdminMode(ctx, services))) return next();
      await showAdminPurchases(ctx, services);
    })
  );

  bot.action('admin:menu', wrapHandler((ctx) => showAdminMenu(ctx, services)));
  bot.action('admin:noop', wrapHandler((ctx) => answerCallback(ctx)));
  bot.action('admin:categories', wrapHandler((ctx) => showAdminCategories(ctx, services)));
  bot.action(/^admin:category:(\d+)$/, wrapHandler((ctx) => showAdminCategory(ctx, services, Number(ctx.match[1]))));
  bot.action(/^admin:bundle:(\d+)$/, wrapHandler((ctx) => showAdminBundle(ctx, services, Number(ctx.match[1]))));
  bot.action(
    /^admin:bundle:photos:(\d+):(\d+)$/,
    wrapHandler((ctx) =>
      showAdminBundlePhotos(ctx, services, Number(ctx.match[1]), Number(ctx.match[2]))
    )
  );

  bot.action(
    'admin:category:add',
    wrapHandler(async (ctx) => {
      assertAdmin(ctx);
      await answerCallback(ctx);
      await services.sessionRepository.set(ctx.from.id, 'ADMIN_ADD_CATEGORY_TITLE');
      await ctx.reply(
        'Введите название новой категории. Для отмены отправьте /cancel или нажмите «Назад».',
        adminGlobalKeyboard()
      );
    })
  );

  bot.action(
    /^admin:bundle:add:(\d+)$/,
    wrapHandler(async (ctx) => {
      assertAdmin(ctx);
      await answerCallback(ctx);
      await services.sessionRepository.set(ctx.from.id, 'ADMIN_ADD_BUNDLE_TITLE', {
        categoryId: Number(ctx.match[1]),
      });
      await ctx.reply(
        'Введите название новой подборки. Для отмены отправьте /cancel или нажмите «Назад».',
        adminGlobalKeyboard()
      );
    })
  );

  bot.action(
    'admin:bundle:manage',
    wrapHandler(async (ctx) => {
      assertAdmin(ctx);
      await answerCallback(ctx);
      await services.sessionRepository.set(ctx.from.id, 'ADMIN_MANAGE_BUNDLE_ID');
      await ctx.reply(
        'Введите ID подборки, которой нужно управлять. Для отмены отправьте /cancel или нажмите «Назад».',
        adminGlobalKeyboard()
      );
    })
  );

  bot.action(
    /^admin:bundle:field:(\d+):(title|description|priceAmount)$/,
    wrapHandler(async (ctx) => {
      assertAdmin(ctx);
      await answerCallback(ctx);
      const bundleId = Number(ctx.match[1]);
      const field = ctx.match[2];
      await services.sessionRepository.set(ctx.from.id, 'ADMIN_EDIT_BUNDLE_FIELD', {
        bundleId,
        field,
      });
      const labels = {
        title: 'новое название',
        description: 'новое описание',
        priceAmount: 'новую цену в рублях',
      };
      await ctx.reply(
        `Введите ${labels[field]}. Для отмены отправьте /cancel или нажмите «Назад».`,
        adminGlobalKeyboard()
      );
    })
  );

  bot.action(
    /^admin:bundle:preview:(\d+)$/,
    wrapHandler(async (ctx) => {
      assertAdmin(ctx);
      await answerCallback(ctx);
      await services.sessionRepository.set(ctx.from.id, 'ADMIN_ADD_PREVIEW_FILE', {
        bundleId: Number(ctx.match[1]),
      });
      await ctx.reply(
        'Отправьте preview-фото с логотипом или вставьте его file_id. Для отмены отправьте /cancel или нажмите «Назад».',
        adminGlobalKeyboard()
      );
    })
  );

  bot.action(
    /^admin:bundle:photo:addpair:(\d+)$/,
    wrapHandler(async (ctx) => {
      assertAdmin(ctx);
      await answerCallback(ctx);
      await services.sessionRepository.set(ctx.from.id, 'ADMIN_ADD_PHOTO_PAIR_PREVIEW', {
        bundleId: Number(ctx.match[1]),
      });
      await ctx.reply(
        [
          'Отправьте preview-фото с логотипом.',
          'После него бот попросит оригинал без логотипа и добавит оба фото в подборку вместе.',
          'Для отмены отправьте /cancel или нажмите «Назад».',
        ].join('\n'),
        adminGlobalKeyboard()
      );
    })
  );

  bot.action(
    /^admin:bundle:delivery:(\d+)$/,
    wrapHandler(async (ctx) => {
      assertAdmin(ctx);
      await answerCallback(ctx);
      await services.sessionRepository.set(ctx.from.id, 'ADMIN_SET_DELIVERY_FILE', {
        bundleId: Number(ctx.match[1]),
      });
      await ctx.reply(
        [
          'Отправьте оригинал без логотипа фото-сообщением или вставьте его file_id.',
          'Если нужен архив, отправьте документом архивный файл или текст local:archive.zip.',
          'Для отмены отправьте /cancel или нажмите «Назад».',
        ].join('\n'),
        adminGlobalKeyboard()
      );
    })
  );

  bot.action(
    /^admin:bundle:photo:delete:(\d+):(\d+):(\d+)$/,
    wrapHandler(async (ctx) => {
      assertAdmin(ctx);
      await answerCallback(ctx);
      const bundleId = Number(ctx.match[1]);
      const photoNumber = Number(ctx.match[2]);
      const page = Number(ctx.match[3]);
      const bundle = await services.catalogService.getBundleForAdmin(bundleId);
      const preview = bundle.previews?.[photoNumber - 1];
      const deliveryPhoto = bundle.deliveryPhotos?.[photoNumber - 1];

      if (!preview && !deliveryPhoto) {
        await showAdminBundlePhotos(ctx, services, bundleId, page, { sendPreviews: false });
        return;
      }

      await replyOrEdit(
        ctx,
        [
          `Удалить фото №${photoNumber} из подборки "${displayBundleTitle(bundle.title)}"?`,
          '',
          preview ? 'Preview с логотипом будет удалён.' : 'Preview под этим номером нет.',
          deliveryPhoto ? 'Оригинал без логотипа будет удалён.' : 'Оригинала под этим номером нет.',
        ].join('\n'),
        adminConfirmDeletePhotoKeyboard(bundle.id, photoNumber, page)
      );
    })
  );

  bot.action(
    /^admin:bundle:photo:confirm-delete:(\d+):(\d+):(\d+)$/,
    wrapHandler(async (ctx) => {
      assertAdmin(ctx);
      await answerCallback(ctx);
      const bundleId = Number(ctx.match[1]);
      const photoNumber = Number(ctx.match[2]);
      const page = Number(ctx.match[3]);

      await services.adminService.deletePhotoPair(ctx.state.dbUser, bundleId, photoNumber);
      const bundle = await services.catalogService.getBundleForAdmin(bundleId);
      const meta = getPhotoPageMeta(bundle, page);

      await replyOrEdit(
        ctx,
        [`Фото №${photoNumber} удалено.`, '', buildBundlePhotosText(bundle, meta.page)].join('\n'),
        adminBundlePhotoEditorKeyboard(bundle, meta.page)
      );
      sendAdminPreviewPageInBackground(ctx, bundle, meta.page);
    })
  );

  bot.action(
    /^admin:bundle:toggle:(\d+)$/,
    wrapHandler(async (ctx) => {
      assertAdmin(ctx);
      await answerCallback(ctx);
      const bundle = await services.adminService.toggleBundle(
        ctx.state.dbUser,
        Number(ctx.match[1])
      );
      await replyOrEdit(ctx, buildBundleAdminText(bundle), adminBundleKeyboard(bundle));
    })
  );

  bot.action('admin:payments', wrapHandler((ctx) => showAdminPayments(ctx, services)));
  bot.action('admin:purchases', wrapHandler((ctx) => showAdminPurchases(ctx, services)));
}

module.exports = {
  registerAdminHandlers,
  assertAdmin,
  buildBundleAdminText,
  isAdminMode,
  setAdminMode,
  showAdminMenu,
  showAdminCategories,
  showAdminCategory,
  showAdminBundle,
  showAdminBundlePhotos,
  showAdminPurchases,
};
