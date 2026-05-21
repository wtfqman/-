-- Store the category selected at payment creation time for audit and admin views.
ALTER TABLE "Payment" ADD COLUMN "categoryId" INTEGER;

CREATE INDEX "Payment_categoryId_status_idx" ON "Payment"("categoryId", "status");
