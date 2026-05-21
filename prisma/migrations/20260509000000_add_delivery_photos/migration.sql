-- Add stable import identifier for real bundle blocks.
ALTER TABLE "Bundle" ADD COLUMN "slug" TEXT;

-- Store original photos that are delivered after payment when no archive exists.
CREATE TABLE "BundleDeliveryPhoto" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "bundleId" INTEGER NOT NULL,
    "fileId" TEXT NOT NULL,
    "caption" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 100,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BundleDeliveryPhoto_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "Bundle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Bundle_slug_key" ON "Bundle"("slug");
CREATE INDEX "BundleDeliveryPhoto_bundleId_sortOrder_idx" ON "BundleDeliveryPhoto"("bundleId", "sortOrder");
