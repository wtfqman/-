function createUserService({ userRepository, adminTelegramIds }) {
  return {
    upsertFromTelegram(from) {
      return userRepository.upsertFromTelegram(from, adminTelegramIds);
    },

    updateReceiptEmail(userId, receiptEmail) {
      return userRepository.updateReceiptEmail(userId, receiptEmail);
    },

    isAdmin(user) {
      return user?.role === 'ADMIN';
    },
  };
}

module.exports = {
  createUserService,
};
