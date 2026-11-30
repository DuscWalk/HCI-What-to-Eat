-- CreateTable
CREATE TABLE "shops" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL CHECK(length(trim("name")) BETWEEN 1 AND 100),
    "image_url" TEXT,
    "category" TEXT,
    "distance_meters" INTEGER CHECK("distance_meters" BETWEEN 0 AND 2147483647),
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "dishes" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop_id" TEXT NOT NULL,
    "name" TEXT NOT NULL CHECK(length(trim("name")) BETWEEN 1 AND 100),
    "image_url" TEXT,
    "category" TEXT,
    "taste_tags_json" TEXT,
    "allergen_tags_json" TEXT,
    "portion" TEXT CHECK("portion" IN ('SMALL','REGULAR','LARGE')),
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dishes_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- CreateTable
CREATE TABLE "shop_listings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop_id" TEXT NOT NULL,
    "platform_code" TEXT NOT NULL CHECK("platform_code" IN ('MEITUAN','ELEME')),
    "availability" TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK("availability" IN ('AVAILABLE','UNAVAILABLE','UNKNOWN')),
    "eta_minutes" INTEGER CHECK("eta_minutes" BETWEEN 0 AND 2147483647),
    "delivery_fee_cents" INTEGER CHECK("delivery_fee_cents" BETWEEN 0 AND 2147483647),
    "rating_tenths" INTEGER CHECK("rating_tenths" BETWEEN 0 AND 50),
    "sales_count" INTEGER CHECK("sales_count" BETWEEN 0 AND 2147483647),
    "negative_review_rate_permille" INTEGER CHECK("negative_review_rate_permille" BETWEEN 0 AND 1000),
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shop_listings_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- CreateTable
CREATE TABLE "dish_listings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "dish_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "shop_listing_id" TEXT NOT NULL,
    "availability" TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK("availability" IN ('AVAILABLE','UNAVAILABLE','UNKNOWN')),
    "price_cents" INTEGER CHECK("price_cents" BETWEEN 0 AND 2147483647),
    "packaging_fee_cents" INTEGER CHECK("packaging_fee_cents" BETWEEN 0 AND 2147483647),
    "discount_cents" INTEGER CHECK("discount_cents" BETWEEN 0 AND 2147483647),
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dish_listings_dish_id_shop_id_fkey" FOREIGN KEY ("dish_id", "shop_id") REFERENCES "dishes" ("id", "shop_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "dish_listings_shop_listing_id_shop_id_fkey" FOREIGN KEY ("shop_listing_id", "shop_id") REFERENCES "shop_listings" ("id", "shop_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- CreateTable
CREATE TABLE "candidates" (
    "user_id" TEXT NOT NULL,
    "dish_id" TEXT NOT NULL,
    "chosen_listing_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE' CHECK("status" IN ('ACTIVE','DELETED','EXPIRED')),
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status_changed_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" DATETIME,
    "removal_reason" TEXT,

    PRIMARY KEY ("user_id", "dish_id"),
    CONSTRAINT "candidates_status_reason_check" CHECK (
      ("status"='DELETED' AND "removal_reason" IS NOT NULL AND "removal_reason" IN ('USER','CLEAR','REPLACED'))
      OR ("status" IN ('ACTIVE','EXPIRED') AND "removal_reason" IS NULL)
    ),
    CONSTRAINT "candidates_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "candidates_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dishes" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "candidates_chosen_listing_id_dish_id_fkey" FOREIGN KEY ("chosen_listing_id", "dish_id") REFERENCES "dish_listings" ("id", "dish_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- CreateIndex
CREATE INDEX "dishes_shop_id_idx" ON "dishes"("shop_id");

-- CreateIndex
CREATE UNIQUE INDEX "dishes_id_shop_id_key" ON "dishes"("id", "shop_id");

-- CreateIndex
CREATE UNIQUE INDEX "shop_listings_shop_id_platform_code_key" ON "shop_listings"("shop_id", "platform_code");

-- CreateIndex
CREATE UNIQUE INDEX "shop_listings_id_shop_id_key" ON "shop_listings"("id", "shop_id");

-- CreateIndex
CREATE INDEX "dish_listings_shop_listing_id_shop_id_idx" ON "dish_listings"("shop_listing_id", "shop_id");

-- CreateIndex
CREATE INDEX "dish_listings_shop_id_idx" ON "dish_listings"("shop_id");

-- CreateIndex
CREATE UNIQUE INDEX "dish_listings_dish_id_shop_listing_id_key" ON "dish_listings"("dish_id", "shop_listing_id");

-- CreateIndex
CREATE UNIQUE INDEX "dish_listings_id_dish_id_key" ON "dish_listings"("id", "dish_id");

-- CreateIndex
CREATE INDEX "candidates_user_id_status_created_at_idx" ON "candidates"("user_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "candidates_status_expires_at_idx" ON "candidates"("status", "expires_at");

-- CreateIndex
CREATE INDEX "candidates_chosen_listing_id_dish_id_idx" ON "candidates"("chosen_listing_id", "dish_id");
