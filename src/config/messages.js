const { env } = require('./env');

module.exports = {
  welcomeMessage: env.welcomeMessage,
  emptyCatalog: 'Каталог пока пуст. Загляните позже или свяжитесь с владельцем.',
  unexpectedError:
    'Что-то пошло не так. Попробуйте ещё раз чуть позже или напишите владельцу.',
};
