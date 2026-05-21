const { Markup } = require('telegraf');
const {
  displayBundleTitle,
} = require('../../utils/catalogDisplay');

function adminMenuKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('Категории', 'admin:categories')],
    [Markup.button.callback('Добавить категорию', 'admin:category:add')],
    [Markup.button.callback('Управлять подборкой по ID', 'admin:bundle:manage')],
    [Markup.button.callback('Оплаты', 'admin:payments')],
    [Markup.button.callback('Покупки', 'admin:purchases')],
  ]);
}

function adminCategoriesKeyboard(categories) {
  const rows = categories.map((category) => [
    Markup.button.callback(
      `${category.title} (${category._count?.bundles || 0})`,
      `admin:category:${category.id}`
    ),
    Markup.button.callback('+ подборка', `admin:bundle:add:${category.id}`),
  ]);

  rows.push([Markup.button.callback('Добавить категорию', 'admin:category:add')]);
  rows.push([Markup.button.callback('В админ-меню', 'admin:menu')]);

  return Markup.inlineKeyboard(rows);
}

function adminCategoryBundlesKeyboard(category, bundles) {
  const rows = bundles.map((bundle) => [
    Markup.button.callback(displayBundleTitle(bundle.title), `admin:bundle:${bundle.id}`),
  ]);

  rows.push([Markup.button.callback('+ подборка', `admin:bundle:add:${category.id}`)]);
  rows.push([Markup.button.callback('Назад к категориям', 'admin:categories')]);
  rows.push([Markup.button.callback('В админ-меню', 'admin:menu')]);

  return Markup.inlineKeyboard(rows);
}

function adminBundleKeyboard(bundle) {
  const rows = [
    [
      Markup.button.callback('Название', `admin:bundle:field:${bundle.id}:title`),
      Markup.button.callback('Описание', `admin:bundle:field:${bundle.id}:description`),
      Markup.button.callback('Цена', `admin:bundle:field:${bundle.id}:priceAmount`),
    ],
    [Markup.button.callback('Добавить preview', `admin:bundle:preview:${bundle.id}`)],
    [Markup.button.callback('Добавить архив / оригиналы', `admin:bundle:delivery:${bundle.id}`)],
    [
      Markup.button.callback(
        bundle.isActive ? 'Выключить подборку' : 'Включить подборку',
        `admin:bundle:toggle:${bundle.id}`
      ),
    ],
  ];

  if (bundle.categoryId) {
    rows.push([
      Markup.button.callback('Назад к категории', `admin:category:${bundle.categoryId}`),
    ]);
  }

  rows.push([Markup.button.callback('В админ-меню', 'admin:menu')]);

  return Markup.inlineKeyboard(rows);
}

module.exports = {
  adminMenuKeyboard,
  adminCategoriesKeyboard,
  adminCategoryBundlesKeyboard,
  adminBundleKeyboard,
};
