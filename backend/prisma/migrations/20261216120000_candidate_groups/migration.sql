-- 候选分组：同一道菜可以放进多个分组，份数按组各自记；组里每家店可以指定下单平台。
-- 已有候选按用户各放进一个“分组1”。
CREATE TABLE "candidate_groups" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "candidate_groups_name_check" CHECK (length("name") BETWEEN 1 AND 12),
    CONSTRAINT "candidate_groups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX "candidate_groups_user_id_position_idx" ON "candidate_groups"("user_id", "position");
CREATE UNIQUE INDEX "candidate_groups_id_user_id_key" ON "candidate_groups"("id", "user_id");

INSERT INTO "candidate_groups" ("id", "user_id", "name", "position", "created_at", "updated_at")
SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-'
    || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
  "user_id", '分组1', 0, MIN("created_at"), MAX("updated_at")
FROM "candidates" GROUP BY "user_id";

CREATE TABLE "candidate_group_shops" (
    "group_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "shop_listing_id" TEXT NOT NULL,

    PRIMARY KEY ("group_id", "shop_id"),
    CONSTRAINT "candidate_group_shops_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "candidate_groups" ("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "candidate_group_shops_shop_listing_id_shop_id_fkey" FOREIGN KEY ("shop_listing_id", "shop_id") REFERENCES "shop_listings" ("id", "shop_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "candidate_group_shops_shop_listing_id_shop_id_idx" ON "candidate_group_shops"("shop_listing_id", "shop_id");

PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_candidates" (
    "group_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "dish_id" TEXT NOT NULL,
    "chosen_listing_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE' CHECK("status" IN ('ACTIVE','DELETED','EXPIRED')),
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status_changed_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" DATETIME,
    "removal_reason" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1 CHECK ("quantity" BETWEEN 1 AND 9),

    PRIMARY KEY ("group_id", "dish_id"),
    CONSTRAINT "candidates_status_reason_check" CHECK (
      ("status"='DELETED' AND "removal_reason" IS NOT NULL AND "removal_reason" IN ('USER','CLEAR','REPLACED'))
      OR ("status" IN ('ACTIVE','EXPIRED') AND "removal_reason" IS NULL)
    ),
    CONSTRAINT "candidates_group_id_user_id_fkey" FOREIGN KEY ("group_id", "user_id") REFERENCES "candidate_groups" ("id", "user_id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "candidates_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "candidates_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dishes" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "candidates_chosen_listing_id_dish_id_fkey" FOREIGN KEY ("chosen_listing_id", "dish_id") REFERENCES "dish_listings" ("id", "dish_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
INSERT INTO "new_candidates" ("group_id", "user_id", "dish_id", "chosen_listing_id", "status", "created_at", "updated_at", "status_changed_at", "expires_at", "removal_reason", "quantity")
SELECT g."id", c."user_id", c."dish_id", c."chosen_listing_id", c."status", c."created_at", c."updated_at", c."status_changed_at", c."expires_at", c."removal_reason", c."quantity"
FROM "candidates" c JOIN "candidate_groups" g ON g."user_id" = c."user_id";
DROP TABLE "candidates";
ALTER TABLE "new_candidates" RENAME TO "candidates";
CREATE INDEX "candidates_user_id_status_created_at_idx" ON "candidates"("user_id", "status", "created_at");
CREATE INDEX "candidates_status_expires_at_idx" ON "candidates"("status", "expires_at");
CREATE INDEX "candidates_chosen_listing_id_dish_id_idx" ON "candidates"("chosen_listing_id", "dish_id");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- 以前按菜选过的平台，换算成这家店在组里的平台。
INSERT INTO "candidate_group_shops" ("group_id", "shop_id", "shop_listing_id")
SELECT c."group_id", l."shop_id", MIN(l."shop_listing_id")
FROM "candidates" c JOIN "dish_listings" l ON l."id" = c."chosen_listing_id" AND l."dish_id" = c."dish_id"
WHERE c."status" = 'ACTIVE'
GROUP BY c."group_id", l."shop_id";
