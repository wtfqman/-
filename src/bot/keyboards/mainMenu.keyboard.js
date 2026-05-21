const { Markup } = require('telegraf');
const { displayBundleTitle } = require('../../utils/catalogDisplay');

const menuButtons = {
  catalog: 'Каталог',
  purchases: 'Мои покупки',
  contact: 'Связаться',
  admin: 'Админ-меню',
  adminLegacy: 'Админ-панель',
  adminPayments: 'Оплаты',
  adminPurchases: 'Покупки',
  back: 'Назад',
  main: 'Главное меню',
  buy: 'Купить подборку',
  getAgain: 'Скачать подборку повторно',
};

const globalMenuButtons = new Set([
  menuButtons.admin,
  menuButtons.adminLegacy,
  menuButtons.adminPayments,
  menuButtons.adminPurchases,
  menuButtons.catalog,
  menuButtons.purchases,
  menuButtons.contact,
  menuButtons.back,
  menuButtons.main,
  menuButtons.buy,
  menuButtons.getAgain,
]);

const adminModeRows = [[menuButtons.back, menuButtons.adminPurchases]];

function toRows(items, columns = 2) {
  const rows = [];
  for (let index = 0; index < items.length; index += columns) {
    rows.push(items.slice(index, index + columns));
  }
  return rows;
}

function isGlobalMenuButton(text) {
  return globalMenuButtons.has(String(text || '').trim());
}

function adminModeKeyboard() {
  return Markup.keyboard(adminModeRows).resize();
}

function buildAdminKeyboard() {
  return adminModeKeyboard();
}

function adminMinimalKeyboard() {
  return buildAdminKeyboard();
}

function adminGlobalKeyboard() {
  return buildAdminKeyboard();
}

function buildUserKeyboard(rows) {
  const safeRows = rows.filter((row) => Array.isArray(row) && row.length > 0);
  return Markup.keyboard(safeRows).resize();
}

function buildKeyboard(rows) {
  return buildUserKeyboard(rows);
}

function mainMenuKeyboard(isAdmin = false) {
  return buildKeyboard(
    [
      [menuButtons.catalog, menuButtons.purchases],
      [menuButtons.contact],
    ],
    isAdmin
  );
}

function catalogMenuKeyboard(categories, isAdmin = false) {
  return buildKeyboard(
    [
      ...toRows(categories.map((category) => category.title), 2),
      [menuButtons.purchases, menuButtons.contact],
      [menuButtons.main],
    ],
    isAdmin
  );
}

function categoryBundlesMenuKeyboard(bundles, isAdmin = false) {
  return buildKeyboard(
    [
      ...bundles.map((bundle) => [displayBundleTitle(bundle.title)]),
      [menuButtons.back, menuButtons.catalog],
      [menuButtons.purchases, menuButtons.contact],
    ],
    isAdmin
  );
}

function categoryMenuKeyboard(isAdmin = false) {
  return buildKeyboard(
    [
      [menuButtons.back, menuButtons.catalog],
      [menuButtons.purchases, menuButtons.contact],
    ],
    isAdmin
  );
}

function bundleMenuKeyboard(alreadyPurchased = false, isAdmin = false) {
  return buildKeyboard(
    [
      [alreadyPurchased ? menuButtons.getAgain : menuButtons.buy],
      [menuButtons.back, menuButtons.catalog],
      [menuButtons.purchases, menuButtons.contact],
    ],
    isAdmin
  );
}

function paymentMenuKeyboard(isAdmin = false) {
  return buildKeyboard(
    [
      [menuButtons.back, menuButtons.contact],
      [menuButtons.catalog],
    ],
    isAdmin
  );
}

function purchasesMenuKeyboard(isAdmin = false) {
  return buildKeyboard(
    [
      [menuButtons.catalog],
      [menuButtons.contact, menuButtons.main],
    ],
    isAdmin
  );
}

function purchaseListMenuKeyboard(purchases, isAdmin = false) {
  return buildKeyboard(
    [
      ...purchases.map((purchase) => [displayBundleTitle(purchase.bundle.title)]),
      [menuButtons.catalog, menuButtons.contact],
      [menuButtons.main],
    ],
    isAdmin
  );
}

function contactMenuKeyboard(isAdmin = false) {
  return buildKeyboard(
    [
      [menuButtons.catalog, menuButtons.purchases],
      [menuButtons.main],
    ],
    isAdmin
  );
}

module.exports = {
  menuButtons,
  buildUserKeyboard,
  buildAdminKeyboard,
  adminModeKeyboard,
  adminMinimalKeyboard,
  adminGlobalKeyboard,
  isGlobalMenuButton,
  catalogMenuKeyboard,
  categoryBundlesMenuKeyboard,
  mainMenuKeyboard,
  categoryMenuKeyboard,
  bundleMenuKeyboard,
  paymentMenuKeyboard,
  purchaseListMenuKeyboard,
  purchasesMenuKeyboard,
  contactMenuKeyboard,
};
