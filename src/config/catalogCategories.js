const { catalogCategories: sourceCatalogCategories } = require('./catalog');

const catalogCategories = sourceCatalogCategories.map((category) => ({
  slug: category.key,
  title: category.title,
  sortOrder: category.sortOrder,
  legacySlugs: category.legacyKeys || [],
}));

function findCatalogCategory(slug) {
  return catalogCategories.find((category) => category.slug === slug) || null;
}

module.exports = {
  catalogCategories,
  findCatalogCategory,
};
