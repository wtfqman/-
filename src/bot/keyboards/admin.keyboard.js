const { Markup } = require('telegraf');
const {
  displayBundleTitle,
} = require('../../utils/catalogDisplay');

const ADMIN_PHOTO_PAGE_SIZE = 10;

function getPhotoPageMeta(bundle, page = 1) {
  const totalPhotos = Math.max(bundle.previews?.length || 0, bundle.deliveryPhotos?.length || 0);
  const totalPages = Math.max(1, Math.ceil(totalPhotos / ADMIN_PHOTO_PAGE_SIZE));
  const safePage = Math.min(Math.max(Number(page) || 1, 1), totalPages);
  const start = (safePage - 1) * ADMIN_PHOTO_PAGE_SIZE;
  const end = Math.min(start + ADMIN_PHOTO_PAGE_SIZE, totalPhotos);

  return {
    totalPhotos,
    totalPages,
    page: safePage,
    start,
    end,
  };
}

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
    [Markup.button.callback('Добавить фото парой', `admin:bundle:photo:addpair:${bundle.id}`)],
    [Markup.button.callback('Редактировать фото', `admin:bundle:photos:${bundle.id}:1`)],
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

function adminBundlePhotoEditorKeyboard(bundle, page = 1) {
  const meta = getPhotoPageMeta(bundle, page);
  const rows = [];

  for (let index = meta.start; index < meta.end; index += 5) {
    const row = [];
    for (let itemIndex = index; itemIndex < Math.min(index + 5, meta.end); itemIndex += 1) {
      const photoNumber = itemIndex + 1;
      row.push(
        Markup.button.callback(
          `Удалить ${photoNumber}`,
          `admin:bundle:photo:delete:${bundle.id}:${photoNumber}:${meta.page}`
        )
      );
    }
    rows.push(row);
  }

  if (meta.totalPages > 1) {
    const navRow = [];
    if (meta.page > 1) {
      navRow.push(
        Markup.button.callback('Назад', `admin:bundle:photos:${bundle.id}:${meta.page - 1}`)
      );
    }
    navRow.push(Markup.button.callback(`${meta.page}/${meta.totalPages}`, 'admin:noop'));
    if (meta.page < meta.totalPages) {
      navRow.push(
        Markup.button.callback('Дальше', `admin:bundle:photos:${bundle.id}:${meta.page + 1}`)
      );
    }
    rows.push(navRow);
  }

  rows.push([Markup.button.callback('Добавить фото парой', `admin:bundle:photo:addpair:${bundle.id}`)]);
  rows.push([Markup.button.callback('Назад к подборке', `admin:bundle:${bundle.id}`)]);
  rows.push([Markup.button.callback('В админ-меню', 'admin:menu')]);

  return Markup.inlineKeyboard(rows);
}

function adminConfirmDeletePhotoKeyboard(bundleId, photoNumber, page = 1) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(
        'Да, удалить',
        `admin:bundle:photo:confirm-delete:${bundleId}:${photoNumber}:${page}`
      ),
    ],
    [Markup.button.callback('Отмена', `admin:bundle:photos:${bundleId}:${page}`)],
  ]);
}

module.exports = {
  ADMIN_PHOTO_PAGE_SIZE,
  adminMenuKeyboard,
  adminCategoriesKeyboard,
  adminCategoryBundlesKeyboard,
  adminBundleKeyboard,
  adminBundlePhotoEditorKeyboard,
  adminConfirmDeletePhotoKeyboard,
  getPhotoPageMeta,
};
