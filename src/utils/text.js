function formatPrice(amount, currency = 'RUB') {
  const value = (amount / 100).toLocaleString('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  if (currency === 'RUB') return `${value} руб`;
  return `${value} ${currency}`;
}

function truncate(text, maxLength = 3500) {
  const value = String(text || '');
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 1)}...`;
}

function mentionUser(user) {
  if (!user) return 'unknown';
  if (user.username) return `@${user.username}`;
  return [user.firstName, user.lastName].filter(Boolean).join(' ') || `ID ${user.telegramId}`;
}

module.exports = {
  formatPrice,
  truncate,
  mentionUser,
};
