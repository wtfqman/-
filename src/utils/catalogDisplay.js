function displayBundleTitle(title) {
  const value = String(title || '').trim();
  const match = value.match(/^(.*?)\s*\.\s*Блок\s+(\d+)\s*$/i);
  if (!match) return value.replace(/\s*\/\s*/g, '/');

  const baseTitle = match[1].trim().replace(/\s*\/\s*/g, '/');
  const blockNumber = match[2];

  return `${baseTitle}. Подборка ${blockNumber}`;
}

function getBundlePhotoCount(bundle) {
  if (Number.isInteger(bundle?.deliveryPhotoCount)) return bundle.deliveryPhotoCount;
  if (Array.isArray(bundle?.deliveryPhotos)) return bundle.deliveryPhotos.length;
  if (Array.isArray(bundle?.deliveryPhotoFileIds)) return bundle.deliveryPhotoFileIds.length;
  if (Number.isInteger(bundle?._count?.deliveryPhotos)) return bundle._count.deliveryPhotos;
  return 0;
}

function formatPhotoCount(count) {
  return `${Number(count) || 0} фото`;
}

module.exports = {
  displayBundleTitle,
  formatPhotoCount,
  getBundlePhotoCount,
};
