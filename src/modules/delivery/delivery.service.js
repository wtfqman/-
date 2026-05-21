const { AppError } = require('../../utils/errors');
const { createLogger } = require('../../utils/logger');

const logger = createLogger('delivery-service');

function createDeliveryService({ purchaseRepository, bundleDeliveryService }) {
  function assertPurchaseOwner(purchase, expectedUserId) {
    if (expectedUserId === undefined || expectedUserId === null) return;

    if (Number(purchase.userId) !== Number(expectedUserId)) {
      throw new AppError('Purchase belongs to another user', {
        code: 'PURCHASE_FORBIDDEN',
        userMessage: 'Эта покупка принадлежит другому пользователю.',
      });
    }
  }

  return {
    async deliverPurchase(telegram, chatId, purchaseId, options = {}) {
      const purchase = await purchaseRepository.findById(purchaseId);
      if (!purchase || purchase.status !== 'ACTIVE') {
        throw new AppError('Purchase not found', {
          code: 'PURCHASE_NOT_FOUND',
          userMessage: 'Покупка не найдена.',
        });
      }
      assertPurchaseOwner(purchase, options.expectedUserId);

      try {
        await bundleDeliveryService.sendPaidBundle(
          {
            telegram,
            chatId,
          },
          purchase.bundle,
          {
            finalMessage: options.finalMessage,
          }
        );
        await purchaseRepository.markDelivered(purchase.id);
        logger.info(
          { purchaseId: purchase.id, bundleId: purchase.bundleId, chatId },
          'Bundle delivered'
        );
      } catch (error) {
        logger.error(
          {
            error,
            purchaseId: purchase.id,
            bundleId: purchase.bundleId,
            chatId,
          },
          'Bundle delivery failed'
        );
        await purchaseRepository.incrementDeliveryAttempts(purchase.id).catch((dbError) => {
          logger.error({ dbError, purchaseId: purchase.id }, 'Failed to increment attempts');
        });
        throw error;
      }
    },
  };
}

module.exports = {
  createDeliveryService,
};
