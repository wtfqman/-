const { Telegraf } = require('telegraf');
const prisma = require('./prisma/client');
const { env } = require('./config/env');
const { handleBotError } = require('./bot/middlewares/error.middleware');
const { createUserMiddleware } = require('./bot/middlewares/user.middleware');
const { createUserRepository } = require('./repositories/user.repository');
const { createCategoryRepository } = require('./repositories/category.repository');
const { createBundleRepository } = require('./repositories/bundle.repository');
const { createPaymentRepository } = require('./repositories/payment.repository');
const { createPurchaseRepository } = require('./repositories/purchase.repository');
const { createSessionRepository } = require('./repositories/session.repository');
const { createAdminActionRepository } = require('./repositories/adminAction.repository');
const { createUserService } = require('./modules/users/user.service');
const { createCatalogService } = require('./modules/catalog/catalog.service');
const { createOrderService } = require('./modules/orders/order.service');
const { createDeliveryService } = require('./modules/delivery/delivery.service');
const { createYooKassaProvider } = require('./modules/payments/providers/yookassa.provider');
const { createPaymentService } = require('./modules/payments/payment.service');
const { createAdminService } = require('./modules/admin/admin.service');
const { createBundleDeliveryService } = require('./services/bundleDeliveryService');
const { registerStartHandlers } = require('./bot/handlers/start.handler');
const { registerCatalogHandlers } = require('./bot/handlers/catalog.handler');
const { registerPurchasesHandlers } = require('./bot/handlers/purchases.handler');
const { registerContactHandlers } = require('./bot/handlers/contact.handler');
const { registerMenuActionHandlers } = require('./bot/handlers/menuActions.handler');
const { registerAdminHandlers } = require('./bot/handlers/admin.handler');
const { registerAdminStateHandlers } = require('./bot/handlers/adminState.handler');
const { registerFileIdHandlers } = require('./bot/handlers/fileId.handler');

function createServices() {
  const userRepository = createUserRepository(prisma);
  const categoryRepository = createCategoryRepository(prisma);
  const bundleRepository = createBundleRepository(prisma);
  const paymentRepository = createPaymentRepository(prisma);
  const purchaseRepository = createPurchaseRepository(prisma);
  const sessionRepository = createSessionRepository(prisma);
  const adminActionRepository = createAdminActionRepository(prisma);

  const userService = createUserService({
    userRepository,
    adminTelegramIds: env.adminTelegramIds,
  });

  const catalogService = createCatalogService({
    categoryRepository,
    bundleRepository,
    purchaseRepository,
  });

  const orderService = createOrderService({
    prisma,
    paymentRepository,
    purchaseRepository,
  });

  const bundleDeliveryService = createBundleDeliveryService({
    bundleRepository,
  });

  const deliveryService = createDeliveryService({
    purchaseRepository,
    bundleDeliveryService,
  });

  const yookassaProvider = createYooKassaProvider({
    config: env.yookassa,
  });

  const paymentService = createPaymentService({
    paymentRepository,
    bundleRepository,
    purchaseRepository,
    orderService,
    provider: yookassaProvider,
  });

  const adminService = createAdminService({
    categoryRepository,
    bundleRepository,
    paymentRepository,
    orderService,
    adminActionRepository,
  });

  return {
    prisma,
    userRepository,
    categoryRepository,
    bundleRepository,
    paymentRepository,
    purchaseRepository,
    sessionRepository,
    adminActionRepository,
    userService,
    catalogService,
    orderService,
    bundleDeliveryService,
    deliveryService,
    paymentService,
    adminService,
  };
}

function createBot() {
  const bot = new Telegraf(env.botToken);
  const services = createServices();

  bot.use(createUserMiddleware({ userService: services.userService }));

  // Admin state handler регистрируется до обычных текстовых handlers, чтобы шаги админки не путались с меню.
  registerAdminStateHandlers(bot, services);
  registerFileIdHandlers(bot);
  registerStartHandlers(bot, services);
  registerCatalogHandlers(bot, services);
  registerPurchasesHandlers(bot, services);
  registerContactHandlers(bot, services);
  registerMenuActionHandlers(bot, services);
  registerAdminHandlers(bot, services);

  bot.catch((error, ctx) => handleBotError(error, ctx));

  return {
    bot,
    services,
  };
}

module.exports = {
  createBot,
  createServices,
};
