const menuScenes = {
  root: 'MENU_ROOT',
  category: 'CATALOG_CATEGORY',
  bundle: 'CATALOG_BUNDLE',
  payment: 'PAYMENT',
  paymentEmail: 'PAYMENT_EMAIL',
  purchases: 'PURCHASES',
  contact: 'CONTACT',
};

function isAdminScene(scene) {
  return typeof scene === 'string' && scene.startsWith('ADMIN_');
}

async function getMenuState(ctx, services) {
  if (!ctx.from?.id) return null;

  const session = await services.sessionRepository.get(ctx.from.id);
  if (!session?.scene || isAdminScene(session.scene)) return null;

  return session;
}

async function setMenuState(ctx, services, scene, data = {}) {
  if (!ctx.from?.id) return;
  await services.sessionRepository.set(ctx.from.id, scene, data);
}

module.exports = {
  menuScenes,
  isAdminScene,
  getMenuState,
  setMenuState,
};
