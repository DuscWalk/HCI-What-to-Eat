-- Minimal catalog/profile prerequisites; their owners extend these with additive migrations.
CREATE TABLE "users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL CHECK(length("token_hash") = 64),
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" DATETIME NOT NULL CHECK("expires_at" > "created_at"),
    FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE TABLE "user_settings" (
    "user_id" TEXT NOT NULL PRIMARY KEY,
    "preferences_json" TEXT NOT NULL,
    "consents_json" TEXT NOT NULL,
    "settings_json" TEXT NOT NULL,
    "updated_at" DATETIME NOT NULL,
    FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE TABLE "shops" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL CHECK(length(trim("name")) BETWEEN 1 AND 100)
);
CREATE TABLE "dishes" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop_id" TEXT NOT NULL,
    "name" TEXT NOT NULL CHECK(length(trim("name")) BETWEEN 1 AND 100),
    FOREIGN KEY ("shop_id") REFERENCES "shops" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE TABLE "shop_listings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop_id" TEXT NOT NULL,
    "platform_code" TEXT NOT NULL CHECK("platform_code" IN ('MEITUAN', 'ELEME')),
    "availability" TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK("availability" IN ('AVAILABLE', 'UNAVAILABLE', 'UNKNOWN')),
    FOREIGN KEY ("shop_id") REFERENCES "shops" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE TABLE "records" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "shop_listing_id" TEXT,
    "kind" TEXT NOT NULL CHECK("kind" IN ('SELECTED', 'CANDIDATE_NOT_SELECTED', 'PREVIOUSLY_ORDERED')),
    "source" TEXT NOT NULL CHECK("source" IN ('USER_ACTION', 'MOCK_HISTORY')),
    "occurred_at" DATETIME NOT NULL,
    "shop_name_snapshot" TEXT NOT NULL CHECK(length(trim("shop_name_snapshot")) BETWEEN 1 AND 100),
    "reason" TEXT CHECK("reason" IS NULL OR length("reason") <= 200),
    "use_for_recommendation" BOOLEAN NOT NULL DEFAULT true CHECK("use_for_recommendation" IN (0, 1)),
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    "deleted_at" DATETIME,
    CHECK(("kind" = 'PREVIOUSLY_ORDERED' AND "source" = 'MOCK_HISTORY') OR ("kind" != 'PREVIOUSLY_ORDERED' AND "source" = 'USER_ACTION')),
    FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    FOREIGN KEY ("shop_id") REFERENCES "shops" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY ("shop_listing_id", "shop_id") REFERENCES "shop_listings" ("id", "shop_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE TABLE "record_dishes" (
    "record_id" TEXT NOT NULL,
    "dish_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "dish_name_snapshot" TEXT NOT NULL CHECK(length(trim("dish_name_snapshot")) BETWEEN 1 AND 100),
    PRIMARY KEY ("record_id", "dish_id"),
    FOREIGN KEY ("record_id", "shop_id") REFERENCES "records" ("id", "shop_id") ON DELETE CASCADE ON UPDATE RESTRICT,
    FOREIGN KEY ("dish_id", "shop_id") REFERENCES "dishes" ("id", "shop_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");
CREATE INDEX "dishes_shop_id_idx" ON "dishes"("shop_id");
CREATE UNIQUE INDEX "dishes_id_shop_id_key" ON "dishes"("id", "shop_id");
CREATE UNIQUE INDEX "shop_listings_shop_id_platform_code_key" ON "shop_listings"("shop_id", "platform_code");
CREATE UNIQUE INDEX "shop_listings_id_shop_id_key" ON "shop_listings"("id", "shop_id");
CREATE INDEX "records_user_id_deleted_at_occurred_at_id_idx" ON "records"("user_id", "deleted_at", "occurred_at" DESC, "id" DESC);
CREATE INDEX "records_user_id_shop_id_deleted_at_occurred_at_idx" ON "records"("user_id", "shop_id", "deleted_at", "occurred_at" DESC);
CREATE INDEX "records_shop_listing_id_shop_id_idx" ON "records"("shop_listing_id", "shop_id");
CREATE UNIQUE INDEX "records_user_id_request_id_key" ON "records"("user_id", "request_id");
CREATE UNIQUE INDEX "records_id_shop_id_key" ON "records"("id", "shop_id");
CREATE INDEX "record_dishes_dish_id_shop_id_idx" ON "record_dishes"("dish_id", "shop_id");
CREATE INDEX "record_dishes_record_id_shop_id_idx" ON "record_dishes"("record_id", "shop_id");

CREATE TRIGGER "shop_listing_identity_immutable"
BEFORE UPDATE OF id, shop_id, platform_code ON shop_listings
WHEN NEW.id != OLD.id OR NEW.shop_id != OLD.shop_id OR NEW.platform_code != OLD.platform_code
BEGIN SELECT RAISE(ABORT, 'listing identity is immutable'); END;
