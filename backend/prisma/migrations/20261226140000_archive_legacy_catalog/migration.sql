-- Keep replaced menus for records and preference evidence while excluding them from
-- the active catalog. The cutover script marks old shops archived transactionally.
ALTER TABLE "shops" ADD COLUMN "archived" BOOLEAN NOT NULL DEFAULT false CHECK ("archived" IN (0, 1));
CREATE INDEX "shops_archived_idx" ON "shops"("archived");
