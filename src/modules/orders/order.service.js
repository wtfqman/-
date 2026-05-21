const { AppError } = require('../../utils/errors');
const { createLogger } = require('../../utils/logger');

const logger = createLogger('order-service');

function createOrderService({ prisma, purchaseRepository }) {
  async function markPaymentPaid(paymentId, rawPayload = null) {
    logger.info({ paymentId }, 'Marking payment as paid');

    const result = await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { id: Number(paymentId) },
        include: {
          user: true,
          bundle: true,
          purchase: true,
        },
      });

      if (!payment) {
        throw new AppError('Payment not found', {
          code: 'PAYMENT_NOT_FOUND',
          userMessage: 'Платёж не найден.',
        });
      }

      if (payment.processedAt) {
        const purchase = await tx.purchase.findUnique({
          where: {
            userId_bundleId: {
              userId: payment.userId,
              bundleId: payment.bundleId,
            },
          },
        });

        return {
          payment,
          purchase,
          isNewSuccess: false,
        };
      }

      const existingPurchase = await tx.purchase.findUnique({
        where: {
          userId_bundleId: {
            userId: payment.userId,
            bundleId: payment.bundleId,
          },
        },
      });

      const updatedPayment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'SUCCEEDED',
          rawPayload: rawPayload ? JSON.stringify(rawPayload) : payment.rawPayload,
          processedAt: new Date(),
        },
      });

      if (existingPurchase?.status === 'ACTIVE') {
        return {
          payment: updatedPayment,
          purchase: existingPurchase,
          isNewSuccess: false,
        };
      }

      const purchase = await tx.purchase.upsert({
        where: {
          userId_bundleId: {
            userId: payment.userId,
            bundleId: payment.bundleId,
          },
        },
        update: {
          status: 'ACTIVE',
          paymentId: payment.id,
        },
        create: {
          userId: payment.userId,
          bundleId: payment.bundleId,
          paymentId: payment.id,
          status: 'ACTIVE',
        },
      });

      return {
        payment: updatedPayment,
        purchase,
        isNewSuccess: true,
      };
    });

    const completed = {
      ...result,
      purchase: result.purchase
        ? await purchaseRepository.findById(result.purchase.id)
        : result.purchase,
    };

    logger.info(
      {
        paymentId,
        purchaseId: completed.purchase?.id,
        isNewSuccess: completed.isNewSuccess,
      },
      'Payment marked as paid'
    );

    return completed;
  }

  async function handleSuccessfulPayment(paymentId, rawPayload = null) {
    return markPaymentPaid(paymentId, rawPayload);
  }

  return {
    markPaymentPaid,
    handleSuccessfulPayment,

    completeSuccessfulPayment(paymentId, rawPayload = null) {
      return handleSuccessfulPayment(paymentId, rawPayload);
    },

    listUserPurchases(userId) {
      return purchaseRepository.listByUser(userId);
    },

    listRecentPurchases(limit) {
      return purchaseRepository.listRecent(limit);
    },

    getPurchaseById(id) {
      return purchaseRepository.findById(id);
    },
  };
}

module.exports = {
  createOrderService,
};
