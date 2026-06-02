const { adminBundleKeyboard } = require('../keyboards/admin.keyboard');
const {
  adminGlobalKeyboard,
  isGlobalMenuButton,
  menuButtons,
} = require('../keyboards/mainMenu.keyboard');
const { requireFileId } = require('../../utils/validation');
const { wrapHandler } = require('../middlewares/error.middleware');
const {
  assertAdmin,
  buildBundleAdminText,
  showAdminCategories,
  showAdminBundlePhotos,
  showAdminMenu,
  showAdminPurchases,
} = require('./admin.handler');

function extractFileInput(ctx) {
  const photos = ctx.message?.photo || [];
  if (photos.length > 0) {
    return {
      kind: 'photo',
      value: photos[photos.length - 1].file_id,
    };
  }

  if (ctx.message?.document?.file_id) {
    return {
      kind: 'document',
      value: ctx.message.document.file_id,
    };
  }

  if (ctx.message?.text) {
    const text = ctx.message.text.trim();
    return {
      kind: text.startsWith('local:') ? 'local' : 'text',
      value: text,
    };
  }

  return {
    kind: 'empty',
    value: '',
  };
}

function isPhotoFileInput(input) {
  return input.kind === 'photo' || input.kind === 'text';
}

async function cancelAdminScene(ctx, services, message = 'Действие отменено.') {
  await services.sessionRepository.clear(ctx.from.id);
  await ctx.reply(message, adminGlobalKeyboard());
  await showAdminMenu(ctx, services);
}

function registerAdminStateHandlers(bot, services) {
  bot.command(
    'cancel',
    wrapHandler(async (ctx) => {
      if (!ctx.state.isAdmin) return;
      await cancelAdminScene(ctx, services, 'Действие отменено. Нижнее меню снова активно.');
    })
  );

  bot.on(
    ['text', 'photo', 'document'],
    wrapHandler(async (ctx, next) => {
      if (!ctx.state.isAdmin) return next();

      const session = await services.sessionRepository.get(ctx.from.id);
      if (!session?.scene) return next();
      if (!session.scene.startsWith('ADMIN_')) return next();
      if (session.scene === 'ADMIN_MENU') return next();

      assertAdmin(ctx);

      const text = ctx.message?.text?.trim();
      if (text === '/cancel') {
        await cancelAdminScene(ctx, services, 'Действие отменено. Нижнее меню снова активно.');
        return;
      }

      if (text?.startsWith('/')) {
        await services.sessionRepository.clear(ctx.from.id);
        return next();
      }

      if (text && isGlobalMenuButton(text)) {
        if (text === menuButtons.back) {
          await services.sessionRepository.clear(ctx.from.id);
          return next();
        }

        if (text === menuButtons.adminPurchases) {
          await showAdminPurchases(ctx, services);
          return;
        }

        await services.sessionRepository.clear(ctx.from.id);
        return next();
      }

      switch (session.scene) {
        case 'ADMIN_ADD_CATEGORY_TITLE': {
          const category = await services.adminService.createCategory(ctx.state.dbUser, text);
          await services.sessionRepository.clear(ctx.from.id);
          await ctx.reply(`Категория создана: ${category.title} (ID ${category.id})`);
          await showAdminCategories(ctx, services);
          return;
        }

        case 'ADMIN_ADD_BUNDLE_TITLE': {
          await services.sessionRepository.set(ctx.from.id, 'ADMIN_ADD_BUNDLE_DESCRIPTION', {
            ...session.data,
            title: text,
          });
          await ctx.reply('Введите описание подборки.', adminGlobalKeyboard());
          return;
        }

        case 'ADMIN_ADD_BUNDLE_DESCRIPTION': {
          await services.sessionRepository.set(ctx.from.id, 'ADMIN_ADD_BUNDLE_PRICE', {
            ...session.data,
            description: text,
          });
          await ctx.reply('Введите цену в рублях, например 990.', adminGlobalKeyboard());
          return;
        }

        case 'ADMIN_ADD_BUNDLE_PRICE': {
          const bundle = await services.adminService.createBundle(
            ctx.state.dbUser,
            session.data.categoryId,
            {
              title: session.data.title,
              description: session.data.description,
              price: text,
            }
          );
          const fullBundle = await services.catalogService.getBundleForAdmin(bundle.id);
          await services.sessionRepository.clear(ctx.from.id);
          await ctx.reply(
            `Подборка создана выключенной. Добавьте preview и оригиналы, затем включите её.\n\n${buildBundleAdminText(
              fullBundle
            )}`,
            adminBundleKeyboard(fullBundle)
          );
          return;
        }

        case 'ADMIN_MANAGE_BUNDLE_ID': {
          const bundle = await services.catalogService.getBundleForAdmin(Number(text));
          await services.sessionRepository.clear(ctx.from.id);
          await ctx.reply(buildBundleAdminText(bundle), adminBundleKeyboard(bundle));
          return;
        }

        case 'ADMIN_EDIT_BUNDLE_FIELD': {
          const bundle = await services.adminService.updateBundleField(
            ctx.state.dbUser,
            session.data.bundleId,
            session.data.field,
            text
          );
          await services.sessionRepository.clear(ctx.from.id);
          await ctx.reply(buildBundleAdminText(bundle), adminBundleKeyboard(bundle));
          return;
        }

        case 'ADMIN_ADD_PHOTO_PAIR_PREVIEW': {
          const input = extractFileInput(ctx);
          if (!isPhotoFileInput(input)) {
            await ctx.reply(
              'Отправьте preview-фото с логотипом фото-сообщением или вставьте его file_id.',
              adminGlobalKeyboard()
            );
            return;
          }

          const previewFileId = requireFileId(input.value);
          await services.sessionRepository.set(ctx.from.id, 'ADMIN_ADD_PHOTO_PAIR_DELIVERY', {
            ...session.data,
            previewFileId,
          });
          await ctx.reply(
            'Теперь отправьте оригинал без логотипа фото-сообщением или вставьте его file_id.',
            adminGlobalKeyboard()
          );
          return;
        }

        case 'ADMIN_ADD_PHOTO_PAIR_DELIVERY': {
          const input = extractFileInput(ctx);
          if (!isPhotoFileInput(input)) {
            await ctx.reply(
              'Отправьте оригинал без логотипа фото-сообщением или вставьте его file_id.',
              adminGlobalKeyboard()
            );
            return;
          }

          const deliveryPhotoFileId = requireFileId(input.value);
          await services.adminService.addPhotoPair(
            ctx.state.dbUser,
            session.data.bundleId,
            session.data.previewFileId,
            deliveryPhotoFileId
          );
          await services.sessionRepository.clear(ctx.from.id);
          await ctx.reply('Фото добавлено: preview и оригинал записаны вместе.');
          await showAdminBundlePhotos(ctx, services, session.data.bundleId, 1, {
            sendPreviews: false,
          });
          return;
        }

        case 'ADMIN_ADD_PREVIEW_FILE': {
          const input = extractFileInput(ctx);
          await services.adminService.addPreview(
            ctx.state.dbUser,
            session.data.bundleId,
            input.value
          );
          const bundle = await services.catalogService.getBundleForAdmin(session.data.bundleId);
          await services.sessionRepository.clear(ctx.from.id);
          await ctx.reply(
            `Preview добавлено.\n\n${buildBundleAdminText(bundle)}`,
            adminBundleKeyboard(bundle)
          );
          return;
        }

        case 'ADMIN_SET_DELIVERY_FILE': {
          const input = extractFileInput(ctx);
          if (input.kind === 'local') {
            await services.adminService.setLocalDelivery(
              ctx.state.dbUser,
              session.data.bundleId,
              input.value.replace(/^local:/, '').trim()
            );
          } else if (input.kind === 'document') {
            await services.adminService.setTelegramDelivery(
              ctx.state.dbUser,
              session.data.bundleId,
              input.value
            );
          } else {
            await services.adminService.addDeliveryPhoto(
              ctx.state.dbUser,
              session.data.bundleId,
              input.value
            );
          }

          const bundle = await services.catalogService.getBundleForAdmin(session.data.bundleId);
          await services.sessionRepository.clear(ctx.from.id);
          await ctx.reply(
            `Выдача обновлена.\n\n${buildBundleAdminText(bundle)}`,
            adminBundleKeyboard(bundle)
          );
          return;
        }

        default:
          await cancelAdminScene(
            ctx,
            services,
            'Неизвестное состояние админки сброшено. Выберите действие заново.'
          );
      }
    })
  );
}

module.exports = {
  registerAdminStateHandlers,
};
