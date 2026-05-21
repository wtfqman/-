const fs = require('node:fs');
const path = require('node:path');
const { env } = require('../config/env');
const { AppError } = require('./errors');

function resolveLocalArchivePath(localPath) {
  const cleanPath = String(localPath || '').trim();
  if (!cleanPath) {
    throw new AppError('Local archive path is empty', {
      code: 'EMPTY_LOCAL_PATH',
      userMessage: 'Архив для выдачи не настроен.',
    });
  }

  const basePath = env.localStoragePath;
  const absolutePath = path.isAbsolute(cleanPath)
    ? path.resolve(cleanPath)
    : path.resolve(basePath, cleanPath);
  const relativePath = path.relative(basePath, absolutePath);

  // Архивы выдачи держим внутри LOCAL_STORAGE_PATH, чтобы случайно не отдать системный файл.
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new AppError('Local archive path is outside storage directory', {
      code: 'UNSAFE_LOCAL_PATH',
      userMessage: 'Локальный архив настроен некорректно.',
    });
  }

  if (!fs.existsSync(absolutePath)) {
    throw new AppError(`Archive not found: ${absolutePath}`, {
      code: 'LOCAL_ARCHIVE_NOT_FOUND',
      userMessage: 'Архив пока не найден. Напишите владельцу, пожалуйста.',
    });
  }

  return absolutePath;
}

module.exports = {
  resolveLocalArchivePath,
};
