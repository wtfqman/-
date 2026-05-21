const { AppError } = require('../../utils/errors');

function createCatalogService({ categoryRepository, bundleRepository, purchaseRepository }) {
  return {
    listCategories() {
      return categoryRepository.listActive();
    },

    async listBundlesByCategory(categoryId) {
      const category = await categoryRepository.findById(categoryId);
      if (!category || !category.isActive) {
        throw new AppError('Category not found', {
          code: 'CATEGORY_NOT_FOUND',
          userMessage: 'Категория не найдена или отключена.',
        });
      }

      const bundles = await bundleRepository.listActiveByCategory(category.id);
      return { category, bundles };
    },

    async getActiveBundle(bundleId) {
      const bundle = await bundleRepository.findActiveById(bundleId);
      if (!bundle) {
        throw new AppError('Bundle not found', {
          code: 'BUNDLE_NOT_FOUND',
          userMessage: 'Подборка не найдена или временно отключена.',
        });
      }
      return bundle;
    },

    async getBundleForAdmin(bundleId) {
      const bundle = await bundleRepository.findById(bundleId);
      if (!bundle) {
        throw new AppError('Bundle not found', {
          code: 'BUNDLE_NOT_FOUND',
          userMessage: 'Подборка с таким ID не найдена.',
        });
      }
      return bundle;
    },

    getPurchase(userId, bundleId) {
      return purchaseRepository.findByUserAndBundle(userId, bundleId);
    },
  };
}

module.exports = {
  createCatalogService,
};
