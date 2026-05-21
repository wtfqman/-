const { wrapHandler } = require('../middlewares/error.middleware');

function getLargestPhoto(photos = []) {
  return photos[photos.length - 1] || null;
}

function getFileInfo(message) {
  const photo = getLargestPhoto(message?.photo);
  if (photo?.file_id) {
    return {
      fileId: photo.file_id,
      title: message?.caption?.trim() || 'не указано',
    };
  }

  if (message?.document?.file_id) {
    return {
      fileId: message.document.file_id,
      title: message.document.file_name || message?.caption?.trim() || 'не указано',
    };
  }

  return null;
}

function registerFileIdHandlers(bot) {
  bot.on(
    ['photo', 'document'],
    wrapHandler(async (ctx) => {
      const fileInfo = getFileInfo(ctx.message);
      if (!fileInfo) return;

      await ctx.reply([`Название: ${fileInfo.title}`, `Telegram file_id: ${fileInfo.fileId}`].join('\n'));
    })
  );
}

module.exports = {
  registerFileIdHandlers,
};
