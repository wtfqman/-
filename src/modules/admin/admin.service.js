const { AppError } = require('../../utils/errors');
const { parseRubToKopecks, requireFileId, requireText, slugify } = require('../../utils/validation');

function parsePhotoNumber(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) {
    throw new AppError('Invalid photo number', {
      code: 'INVALID_PHOTO_NUMBER',
      userMessage: 'Укажите номер фото целым числом от 1.',
    });
  }
  return number;
}

function createAdminService({
  categoryRepository,
  bundleRepository,
  paymentRepository,
  orderService,
  adminActionRepository,
}) {
  async function uniqueSlug(title) {
    const baseSlug = slugify(title);
    let candidate = baseSlug;
    let index = 2;

    while (await categoryRepository.findBySlug(candidate)) {
      candidate = `${baseSlug}-${index}`;
      index += 1;
    }

    return candidate;
  }

  async function log(adminUser, action, details = {}) {
    return adminActionRepository.create({
      adminUserId: adminUser?.id,
      action,
      entityType: details.entityType,
      entityId: details.entityId,
      payload: details.payload,
    });
  }

  return {
    listCategories() {
      return categoryRepository.listVisibleForAdmin();
    },

    async createCategory(adminUser, title) {
      const safeTitle = requireText(title, 'Название категории', { max: 120 });
      const category = await categoryRepository.create({
        title: safeTitle,
        slug: await uniqueSlug(safeTitle),
        isActive: true,
        sortOrder: 100,
      });
      await log(adminUser, 'CATEGORY_CREATE', {
        entityType: 'Category',
        entityId: category.id,
        payload: { title: safeTitle },
      });
      return category;
    },

    async createBundle(adminUser, categoryId, data) {
      const category = await categoryRepository.findById(categoryId);
      if (!category) {
        throw new AppError('Category not found', {
          code: 'CATEGORY_NOT_FOUND',
          userMessage: 'Категория не найдена.',
        });
      }

      const bundle = await bundleRepository.create({
        categoryId: category.id,
        title: requireText(data.title, 'Название подборки', { max: 160 }),
        description: requireText(data.description, 'Описание подборки', { max: 2000 }),
        priceAmount: parseRubToKopecks(data.price),
        currency: 'RUB',
        isActive: false,
        sortOrder: 100,
      });

      await log(adminUser, 'BUNDLE_CREATE', {
        entityType: 'Bundle',
        entityId: bundle.id,
        payload: { categoryId: category.id },
      });

      return bundle;
    },

    async updateBundleField(adminUser, bundleId, field, value) {
      const allowedFields = {
        title: () => requireText(value, 'Название подборки', { max: 160 }),
        description: () => requireText(value, 'Описание подборки', { max: 2000 }),
        priceAmount: () => parseRubToKopecks(value),
      };

      if (!allowedFields[field]) {
        throw new AppError('Unsupported bundle field', {
          code: 'UNSUPPORTED_BUNDLE_FIELD',
          userMessage: 'Это поле нельзя изменить через админку.',
        });
      }

      const bundle = await bundleRepository.update(bundleId, {
        [field]: allowedFields[field](),
      });
      await log(adminUser, 'BUNDLE_UPDATE', {
        entityType: 'Bundle',
        entityId: bundle.id,
        payload: { field },
      });
      return bundle;
    },

    async addPreview(adminUser, bundleId, fileId, caption = null) {
      const safeFileId = requireFileId(fileId);
      const bundle = await bundleRepository.findById(bundleId);
      if (!bundle) {
        throw new AppError('Bundle not found', {
          code: 'BUNDLE_NOT_FOUND',
          userMessage: 'Подборка с таким ID не найдена.',
        });
      }

      const preview = await bundleRepository.addPreview(bundle.id, safeFileId, caption);
      await log(adminUser, 'BUNDLE_PREVIEW_ADD', {
        entityType: 'Bundle',
        entityId: bundle.id,
        payload: { previewId: preview.id },
      });
      return preview;
    },

    async setTelegramDelivery(adminUser, bundleId, fileId) {
      const safeFileId = requireFileId(fileId);
      const bundle = await bundleRepository.findById(bundleId);
      if (!bundle) {
        throw new AppError('Bundle not found', {
          code: 'BUNDLE_NOT_FOUND',
          userMessage: 'Подборка с таким ID не найдена.',
        });
      }

      const delivery = await bundleRepository.upsertDelivery(bundle.id, {
        mode: 'TELEGRAM_FILE_ID',
        archiveFileId: safeFileId,
        localPath: null,
      });
      await log(adminUser, 'BUNDLE_DELIVERY_SET', {
        entityType: 'Bundle',
        entityId: bundle.id,
        payload: { mode: 'TELEGRAM_FILE_ID' },
      });
      return delivery;
    },

    async addDeliveryPhoto(adminUser, bundleId, fileId, caption = null) {
      const safeFileId = requireFileId(fileId);
      const bundle = await bundleRepository.findById(bundleId);
      if (!bundle) {
        throw new AppError('Bundle not found', {
          code: 'BUNDLE_NOT_FOUND',
          userMessage: 'Подборка с таким ID не найдена.',
        });
      }

      const deliveryPhoto = await bundleRepository.addDeliveryPhoto(
        bundle.id,
        safeFileId,
        caption
      );
      await log(adminUser, 'BUNDLE_DELIVERY_PHOTO_ADD', {
        entityType: 'Bundle',
        entityId: bundle.id,
        payload: { deliveryPhotoId: deliveryPhoto.id },
      });
      return deliveryPhoto;
    },

    async addPhotoPair(adminUser, bundleId, previewFileId, deliveryPhotoFileId) {
      const safePreviewFileId = requireFileId(previewFileId);
      const safeDeliveryPhotoFileId = requireFileId(deliveryPhotoFileId);

      if (safePreviewFileId === safeDeliveryPhotoFileId) {
        throw new AppError('Preview and delivery photo file ids are equal', {
          code: 'PHOTO_PAIR_FILE_IDS_MATCH',
          userMessage:
            'Preview с логотипом и оригинал без логотипа должны быть разными фото.',
        });
      }

      const bundle = await bundleRepository.findById(bundleId);
      if (!bundle) {
        throw new AppError('Bundle not found', {
          code: 'BUNDLE_NOT_FOUND',
          userMessage: 'Подборка с таким ID не найдена.',
        });
      }

      const pair = await bundleRepository.addPhotoPair(
        bundle.id,
        safePreviewFileId,
        safeDeliveryPhotoFileId
      );

      await log(adminUser, 'BUNDLE_PHOTO_PAIR_ADD', {
        entityType: 'Bundle',
        entityId: bundle.id,
        payload: {
          previewId: pair.preview.id,
          deliveryPhotoId: pair.deliveryPhoto.id,
        },
      });

      return pair;
    },

    async deletePhotoPair(adminUser, bundleId, photoNumber) {
      const safePhotoNumber = parsePhotoNumber(photoNumber);
      const bundle = await bundleRepository.findById(bundleId);
      if (!bundle) {
        throw new AppError('Bundle not found', {
          code: 'BUNDLE_NOT_FOUND',
          userMessage: 'Подборка с таким ID не найдена.',
        });
      }

      const maxPhotoNumber = Math.max(
        bundle.previews?.length || 0,
        bundle.deliveryPhotos?.length || 0
      );

      if (safePhotoNumber > maxPhotoNumber) {
        throw new AppError('Photo number not found', {
          code: 'PHOTO_NUMBER_NOT_FOUND',
          userMessage: `Фото №${safePhotoNumber} в этой подборке нет.`,
        });
      }

      const deleted = await bundleRepository.deletePhotoPairByNumber(bundle.id, safePhotoNumber);
      if (!deleted.preview && !deleted.deliveryPhoto) {
        throw new AppError('Photo pair not found', {
          code: 'PHOTO_PAIR_NOT_FOUND',
          userMessage: `Фото №${safePhotoNumber} в этой подборке нет.`,
        });
      }

      await log(adminUser, 'BUNDLE_PHOTO_PAIR_DELETE', {
        entityType: 'Bundle',
        entityId: bundle.id,
        payload: {
          photoNumber: safePhotoNumber,
          previewId: deleted.preview?.id || null,
          deliveryPhotoId: deleted.deliveryPhoto?.id || null,
        },
      });

      return deleted;
    },

    async setLocalDelivery(adminUser, bundleId, localPath) {
      const safePath = requireText(localPath, 'Путь к архиву', { max: 1000 });
      const bundle = await bundleRepository.findById(bundleId);
      if (!bundle) {
        throw new AppError('Bundle not found', {
          code: 'BUNDLE_NOT_FOUND',
          userMessage: 'Подборка с таким ID не найдена.',
        });
      }

      const delivery = await bundleRepository.upsertDelivery(bundle.id, {
        mode: 'LOCAL_PATH',
        archiveFileId: null,
        localPath: safePath,
      });
      await log(adminUser, 'BUNDLE_DELIVERY_SET', {
        entityType: 'Bundle',
        entityId: bundle.id,
        payload: { mode: 'LOCAL_PATH' },
      });
      return delivery;
    },

    async toggleBundle(adminUser, bundleId) {
      const bundle = await bundleRepository.findById(bundleId);
      if (!bundle) {
        throw new AppError('Bundle not found', {
          code: 'BUNDLE_NOT_FOUND',
          userMessage: 'Подборка с таким ID не найдена.',
        });
      }

      const updated = await bundleRepository.update(bundle.id, {
        isActive: !bundle.isActive,
      });

      await log(adminUser, 'BUNDLE_TOGGLE', {
        entityType: 'Bundle',
        entityId: bundle.id,
        payload: { isActive: updated.isActive },
      });
      return updated;
    },

    listRecentPayments(limit = 10) {
      return paymentRepository.listRecent(limit);
    },

    listRecentPurchases(limit = 10) {
      return orderService.listRecentPurchases(limit);
    },
  };
}

module.exports = {
  createAdminService,
};
