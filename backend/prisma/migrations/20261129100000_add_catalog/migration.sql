-- Incremental catalog migration. Preserve the existing profile/session migration.
CREATE TABLE "shops" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "image_url" TEXT,
    "category" TEXT,
    "distance_meters" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shops_name_check" CHECK (length(trim(name)) > 0 AND length(name) <= 100),
    CONSTRAINT "shops_category_check" CHECK (category IS NULL OR length(trim(category)) > 0),
    CONSTRAINT "shops_distance_check" CHECK (distance_meters IS NULL OR (typeof(distance_meters) = 'integer' AND distance_meters BETWEEN 0 AND 2147483647))
);

CREATE TABLE "dishes" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "image_url" TEXT,
    "category" TEXT,
    "taste_tags_json" TEXT,
    "allergen_tags_json" TEXT,
    "portion" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dishes_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "dishes_name_check" CHECK (length(trim(name)) > 0 AND length(name) <= 100),
    CONSTRAINT "dishes_category_check" CHECK (category IS NULL OR length(trim(category)) > 0),
    CONSTRAINT "dishes_portion_check" CHECK (portion IS NULL OR portion IN ('SMALL', 'REGULAR', 'LARGE')),
    CONSTRAINT "dishes_taste_tags_check" CHECK (taste_tags_json IS NULL OR CASE WHEN json_valid(taste_tags_json) THEN json_type(taste_tags_json) = 'array' AND json_array_length(taste_tags_json) <= 20 ELSE 0 END),
    CONSTRAINT "dishes_allergen_tags_check" CHECK (allergen_tags_json IS NULL OR CASE WHEN json_valid(allergen_tags_json) THEN json_type(allergen_tags_json) = 'array' AND json_array_length(allergen_tags_json) <= 20 ELSE 0 END)
);

CREATE TABLE "shop_listings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop_id" TEXT NOT NULL,
    "platform_code" TEXT NOT NULL,
    "availability" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "eta_minutes" INTEGER,
    "delivery_fee_cents" INTEGER,
    "rating_tenths" INTEGER,
    "sales_count" INTEGER,
    "negative_review_rate_permille" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shop_listings_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "shop_listings_platform_check" CHECK (platform_code IN ('MEITUAN', 'ELEME')),
    CONSTRAINT "shop_listings_availability_check" CHECK (availability IN ('AVAILABLE', 'UNAVAILABLE', 'UNKNOWN')),
    CONSTRAINT "shop_listings_eta_check" CHECK (eta_minutes IS NULL OR (typeof(eta_minutes) = 'integer' AND eta_minutes BETWEEN 0 AND 2147483647)),
    CONSTRAINT "shop_listings_delivery_check" CHECK (delivery_fee_cents IS NULL OR (typeof(delivery_fee_cents) = 'integer' AND delivery_fee_cents BETWEEN 0 AND 2147483647)),
    CONSTRAINT "shop_listings_rating_check" CHECK (rating_tenths IS NULL OR (typeof(rating_tenths) = 'integer' AND rating_tenths BETWEEN 0 AND 50)),
    CONSTRAINT "shop_listings_sales_check" CHECK (sales_count IS NULL OR (typeof(sales_count) = 'integer' AND sales_count BETWEEN 0 AND 2147483647)),
    CONSTRAINT "shop_listings_negative_rate_check" CHECK (negative_review_rate_permille IS NULL OR (typeof(negative_review_rate_permille) = 'integer' AND negative_review_rate_permille BETWEEN 0 AND 1000))
);

CREATE TABLE "dish_listings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "dish_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "shop_listing_id" TEXT NOT NULL,
    "availability" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "price_cents" INTEGER,
    "packaging_fee_cents" INTEGER,
    "discount_cents" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dish_listings_dish_id_shop_id_fkey" FOREIGN KEY ("dish_id", "shop_id") REFERENCES "dishes" ("id", "shop_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "dish_listings_shop_listing_id_shop_id_fkey" FOREIGN KEY ("shop_listing_id", "shop_id") REFERENCES "shop_listings" ("id", "shop_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "dish_listings_availability_check" CHECK (availability IN ('AVAILABLE', 'UNAVAILABLE', 'UNKNOWN')),
    CONSTRAINT "dish_listings_price_check" CHECK (price_cents IS NULL OR (typeof(price_cents) = 'integer' AND price_cents BETWEEN 0 AND 2147483647)),
    CONSTRAINT "dish_listings_packaging_check" CHECK (packaging_fee_cents IS NULL OR (typeof(packaging_fee_cents) = 'integer' AND packaging_fee_cents BETWEEN 0 AND 2147483647)),
    CONSTRAINT "dish_listings_discount_check" CHECK (discount_cents IS NULL OR (typeof(discount_cents) = 'integer' AND discount_cents BETWEEN 0 AND 2147483647))
);

CREATE INDEX "dishes_shop_id_idx" ON "dishes"("shop_id");
CREATE UNIQUE INDEX "dishes_id_shop_id_key" ON "dishes"("id", "shop_id");
CREATE UNIQUE INDEX "shop_listings_shop_id_platform_code_key" ON "shop_listings"("shop_id", "platform_code");
CREATE UNIQUE INDEX "shop_listings_id_shop_id_key" ON "shop_listings"("id", "shop_id");
CREATE INDEX "dish_listings_shop_listing_id_shop_id_idx" ON "dish_listings"("shop_listing_id", "shop_id");
CREATE INDEX "dish_listings_shop_id_idx" ON "dish_listings"("shop_id");
CREATE UNIQUE INDEX "dish_listings_dish_id_shop_listing_id_key" ON "dish_listings"("dish_id", "shop_listing_id");
CREATE UNIQUE INDEX "dish_listings_id_dish_id_key" ON "dish_listings"("id", "dish_id");

-- SQLite CHECK cannot query json_each. Validate array leaves and uniqueness in triggers.
CREATE TRIGGER "dishes_tags_insert_check" AFTER INSERT ON "dishes"
BEGIN
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM json_each(NEW.taste_tags_json)
        WHERE type <> 'text' OR length(value) NOT BETWEEN 1 AND 32 OR value <> trim(value)
    ) OR EXISTS (
        SELECT 1 FROM json_each(NEW.allergen_tags_json)
        WHERE type <> 'text' OR length(value) NOT BETWEEN 1 AND 32 OR value <> trim(value)
    ) OR (SELECT count(*) FROM json_each(NEW.taste_tags_json)) <> (SELECT count(DISTINCT value) FROM json_each(NEW.taste_tags_json))
      OR (SELECT count(*) FROM json_each(NEW.allergen_tags_json)) <> (SELECT count(DISTINCT value) FROM json_each(NEW.allergen_tags_json))
    THEN RAISE(ABORT, 'dishes_tags_check') END;
END;

CREATE TRIGGER "dishes_tags_update_check" AFTER UPDATE OF taste_tags_json, allergen_tags_json ON "dishes"
BEGIN
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM json_each(NEW.taste_tags_json)
        WHERE type <> 'text' OR length(value) NOT BETWEEN 1 AND 32 OR value <> trim(value)
    ) OR EXISTS (
        SELECT 1 FROM json_each(NEW.allergen_tags_json)
        WHERE type <> 'text' OR length(value) NOT BETWEEN 1 AND 32 OR value <> trim(value)
    ) OR (SELECT count(*) FROM json_each(NEW.taste_tags_json)) <> (SELECT count(DISTINCT value) FROM json_each(NEW.taste_tags_json))
      OR (SELECT count(*) FROM json_each(NEW.allergen_tags_json)) <> (SELECT count(DISTINCT value) FROM json_each(NEW.allergen_tags_json))
    THEN RAISE(ABORT, 'dishes_tags_check') END;
END;

-- Listing identity/bindings must not be silently reassigned, even without children.
CREATE TRIGGER "shops_identity_immutable" BEFORE UPDATE OF id ON "shops"
WHEN NEW.id IS NOT OLD.id
BEGIN SELECT RAISE(ABORT, 'shops_identity_immutable'); END;
CREATE TRIGGER "dishes_identity_immutable" BEFORE UPDATE OF id ON "dishes"
WHEN NEW.id IS NOT OLD.id
BEGIN SELECT RAISE(ABORT, 'dishes_identity_immutable'); END;
CREATE TRIGGER "shop_listings_identity_immutable" BEFORE UPDATE OF id, shop_id, platform_code ON "shop_listings"
WHEN NEW.id IS NOT OLD.id OR NEW.shop_id IS NOT OLD.shop_id OR NEW.platform_code IS NOT OLD.platform_code
BEGIN SELECT RAISE(ABORT, 'shop_listings_identity_immutable'); END;
CREATE TRIGGER "dish_listings_identity_immutable" BEFORE UPDATE OF id, dish_id, shop_id, shop_listing_id ON "dish_listings"
WHEN NEW.id IS NOT OLD.id OR NEW.dish_id IS NOT OLD.dish_id OR NEW.shop_id IS NOT OLD.shop_id OR NEW.shop_listing_id IS NOT OLD.shop_listing_id
BEGIN SELECT RAISE(ABORT, 'dish_listings_identity_immutable'); END;
