const { Markup } = require('telegraf');
const { env } = require('../../config/env');
const { wrapHandler } = require('../middlewares/error.middleware');
const { contactMenuKeyboard } = require('../keyboards/mainMenu.keyboard');
const { menuScenes, setMenuState } = require('../navigation/menuState');

function normalizeUsername(username) {
  return String(username || '').trim().replace(/^@/, '');
}

function buildContactUrl() {
  if (env.contactUrl) return env.contactUrl;

  const username = normalizeUsername(env.contactUsername);
  if (username) return `https://t.me/${username}`;

  return '';
}

function buildContactText() {
  const username = normalizeUsername(env.contactUsername);
  if (username) return `Напишите владельцу в личные сообщения: @${username}`;
  if (env.contactUrl) return 'Напишите владельцу в личные сообщения по кнопке ниже.';
  return 'Контакт владельца пока не настроен. Заполните CONTACT_USERNAME или CONTACT_URL в .env.';
}

function contactInlineKeyboard() {
  const contactUrl = buildContactUrl();
  if (!contactUrl) return undefined;

  return Markup.inlineKeyboard([[Markup.button.url('Написать в ЛС', contactUrl)]]);
}

function registerContactHandlers(bot, services) {
  async function showContact(ctx) {
    if (ctx.callbackQuery) await ctx.answerCbQuery();
    await setMenuState(ctx, services, menuScenes.contact);
    await ctx.reply('Открываю контакт владельца.', contactMenuKeyboard(ctx.state.isAdmin));
    await ctx.reply(buildContactText(), contactInlineKeyboard());
  }

  bot.hears('Связаться', wrapHandler(showContact));
  bot.action('contact:show', wrapHandler(showContact));
}

module.exports = {
  registerContactHandlers,
};
