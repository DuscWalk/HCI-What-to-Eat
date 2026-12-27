ALTER TABLE "shop_listings" ADD COLUMN "distance_meters" INTEGER CHECK ("distance_meters" >= 0);
ALTER TABLE "shop_listings" ADD COLUMN "delivery_fee_minimum_cents" INTEGER CHECK ("delivery_fee_minimum_cents" >= 0);
ALTER TABLE "shop_listings" ADD COLUMN "delivery_fee_at_minimum_cents" INTEGER CHECK ("delivery_fee_at_minimum_cents" >= 0);
ALTER TABLE "shop_listings" ADD COLUMN "delivery_fee_approximate" BOOLEAN NOT NULL DEFAULT false;
