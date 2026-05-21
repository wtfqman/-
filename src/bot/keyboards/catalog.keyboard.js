const { Markup } = require('telegraf');

function categoriesKeyboard(categories) {
  return Markup.inlineKeyboard(
    categories.map((category) => [
      Markup.button.callback(category.title, `catalog:category:${category.id}`),
    ])
  );
}

function bundlesKeyboard(category, bundles) {
  const rows = bundles.map((bundle) => [
    Markup.button.callback(bundle.title, `catalog:bundle:${bundle.id}`),
  ]);

  rows.push([Markup.button.callback('Назад к категориям', 'catalog:root')]);

  return Markup.inlineKeyboard(rows);
}

function bundleKeyboard(bundle, alreadyPurchased = false) {
  const rows = [];

  if (alreadyPurchased) {
    rows.push([Markup.button.callback('Скачать подборку повторно', `purchase:bundle:${bundle.id}`)]);
  } else {
    rows.push([Markup.button.callback('Купить подборку', `payment:create:${bundle.id}`)]);
  }

  rows.push([Markup.button.callback('Связаться', 'contact:show')]);
  rows.push([Markup.button.callback('Назад к категории', `catalog:category:${bundle.categoryId}`)]);

  return Markup.inlineKeyboard(rows);
}

function paymentKeyboard(payment) {
  const rows = [];
  if (payment.confirmationUrl) {
    rows.push([Markup.button.url('Оплатить', payment.confirmationUrl)]);
  }
  return Markup.inlineKeyboard(rows);
}

module.exports = {
  categoriesKeyboard,
  bundlesKeyboard,
  bundleKeyboard,
  paymentKeyboard,
};
