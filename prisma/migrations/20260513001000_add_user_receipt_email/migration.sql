-- Buyer email is required by YooKassa receipts for 54-FZ fiscalization.
ALTER TABLE "User" ADD COLUMN "receiptEmail" TEXT;
