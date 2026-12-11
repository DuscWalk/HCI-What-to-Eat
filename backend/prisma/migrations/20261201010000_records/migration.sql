CREATE TABLE "records" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "shop_listing_id" TEXT,
    "kind" TEXT NOT NULL CHECK("kind" IN ('SELECTED', 'CANDIDATE_NOT_SELECTED', 'PREVIOUSLY_ORDERED')),
    "source" TEXT NOT NULL CHECK("source" IN ('USER_ACTION', 'MOCK_HISTORY')),
    "occurred_at" DATETIME NOT NULL,
    "shop_name_snapshot" TEXT NOT NULL CHECK(length(trim("shop_name_snapshot")) > 0 AND length("shop_name_snapshot") <= 100),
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
    "dish_name_snapshot" TEXT NOT NULL CHECK(length(trim("dish_name_snapshot")) > 0 AND length("dish_name_snapshot") <= 100),
    PRIMARY KEY ("record_id", "dish_id"),
    FOREIGN KEY ("record_id", "shop_id") REFERENCES "records" ("id", "shop_id") ON DELETE CASCADE ON UPDATE RESTRICT,
    FOREIGN KEY ("dish_id", "shop_id") REFERENCES "dishes" ("id", "shop_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "records_user_id_deleted_at_occurred_at_id_idx" ON "records"("user_id", "deleted_at", "occurred_at" DESC, "id" DESC);
CREATE INDEX "records_user_id_shop_id_deleted_at_occurred_at_idx" ON "records"("user_id", "shop_id", "deleted_at", "occurred_at" DESC);
CREATE INDEX "records_shop_listing_id_shop_id_idx" ON "records"("shop_listing_id", "shop_id");
CREATE UNIQUE INDEX "records_user_id_request_id_key" ON "records"("user_id", "request_id");
CREATE UNIQUE INDEX "records_id_shop_id_key" ON "records"("id", "shop_id");
CREATE INDEX "record_dishes_dish_id_shop_id_idx" ON "record_dishes"("dish_id", "shop_id");
CREATE INDEX "record_dishes_record_id_shop_id_idx" ON "record_dishes"("record_id", "shop_id");
