const { AppError } = require('./errors');

const translitMap = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

function requireText(value, fieldName, options = {}) {
  const text = String(value || '').trim();
  const min = options.min || 1;
  const max = options.max || 500;

  if (text.length < min) {
    throw new AppError(`${fieldName} is required`, {
      code: 'VALIDATION_ERROR',
      userMessage: `${fieldName}: значение не может быть пустым.`,
    });
  }

  if (text.length > max) {
    throw new AppError(`${fieldName} is too long`, {
      code: 'VALIDATION_ERROR',
      userMessage: `${fieldName}: слишком длинное значение. Максимум ${max} символов.`,
    });
  }

  return text;
}

function parsePositiveInteger(value, fieldName) {
  const normalized = String(value || '').trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    throw new AppError(`${fieldName} must be a positive number`, {
      code: 'VALIDATION_ERROR',
      userMessage: `${fieldName}: укажите положительное число.`,
    });
  }

  const number = Number(normalized);
  if (!Number.isFinite(number) || number <= 0) {
    throw new AppError(`${fieldName} must be positive`, {
      code: 'VALIDATION_ERROR',
      userMessage: `${fieldName}: значение должно быть больше нуля.`,
    });
  }

  return number;
}

function parseRubToKopecks(value) {
  const rub = parsePositiveInteger(value, 'Цена');
  return Math.round(rub * 100);
}

function normalizeEmail(value, fieldName = 'Email') {
  const email = requireText(value, fieldName, { max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Invalid email', {
      code: 'INVALID_EMAIL',
      userMessage: `${fieldName}: отправьте корректный email, например name@example.ru.`,
    });
  }

  return email;
}

function normalizeTelegramId(value) {
  if (value === undefined || value === null) {
    throw new AppError('Telegram user id is missing', {
      code: 'TELEGRAM_ID_MISSING',
      userMessage: 'Не удалось определить пользователя Telegram.',
    });
  }
  return BigInt(value);
}

function slugify(value) {
  const transliterated = String(value || '')
    .toLowerCase()
    .split('')
    .map((char) => translitMap[char] ?? char)
    .join('');

  const slug = transliterated
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

  return slug || `item-${Date.now()}`;
}

function isTodoFileId(fileId) {
  const value = String(fileId || '');
  return value.startsWith('TODO_') || value.startsWith('DEMO_') || value.startsWith('PASTE_');
}

function requireFileId(value) {
  const fileId = requireText(value, 'file_id', { max: 1000 });
  if (fileId.length < 10) {
    throw new AppError('file_id is too short', {
      code: 'INVALID_FILE_ID',
      userMessage: 'file_id выглядит слишком коротким. Отправьте файл или корректный file_id.',
    });
  }
  return fileId;
}

function validateTelegramFileIds(items, fieldName, options = {}) {
  if (!Array.isArray(items)) {
    throw new AppError(`${fieldName} must be an array`, {
      code: 'VALIDATION_ERROR',
      userMessage: `${fieldName}: нужен непустой массив file_id.`,
    });
  }

  if (items.length === 0) {
    throw new AppError(`${fieldName} must not be empty`, {
      code: 'VALIDATION_ERROR',
      userMessage: `${fieldName}: массив file_id не может быть пустым.`,
    });
  }

  const seen = new Set();

  return items.map((item, index) => {
    const isObject = item && typeof item === 'object';
    const rawFileId = isObject ? item.fileId : item;
    const fileId = requireFileId(rawFileId);

    if (!options.allowPlaceholders && isTodoFileId(fileId)) {
      throw new AppError(`${fieldName}[${index}] must be a real Telegram file_id`, {
        code: 'INVALID_FILE_ID',
        userMessage: `${fieldName}[${index}]: замените placeholder на реальный Telegram file_id.`,
      });
    }

    if (seen.has(fileId)) {
      throw new AppError(`${fieldName}[${index}] duplicates another file_id`, {
        code: 'DUPLICATE_FILE_ID',
        userMessage: `${fieldName}[${index}]: file_id дублируется.`,
      });
    }

    seen.add(fileId);

    return {
      fileId,
      caption: isObject ? item.caption || null : null,
      sortOrder: isObject && item.sortOrder !== undefined ? item.sortOrder : (index + 1) * 10,
    };
  });
}

module.exports = {
  requireText,
  parsePositiveInteger,
  parseRubToKopecks,
  normalizeEmail,
  normalizeTelegramId,
  slugify,
  isTodoFileId,
  requireFileId,
  validateTelegramFileIds,
};
