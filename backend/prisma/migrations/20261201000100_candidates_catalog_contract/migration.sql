-- B candidates only. Catalog tables, constraints and triggers are owned by A.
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

CREATE INDEX "candidates_user_id_status_created_at_idx" ON "candidates"("user_id", "status", "created_at");
CREATE INDEX "candidates_status_expires_at_idx" ON "candidates"("status", "expires_at");
CREATE INDEX "candidates_chosen_listing_id_dish_id_idx" ON "candidates"("chosen_listing_id", "dish_id");
