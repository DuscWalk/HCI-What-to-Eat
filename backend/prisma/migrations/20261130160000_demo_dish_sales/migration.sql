ALTER TABLE "dish_listings" ADD COLUMN "sales_count" INTEGER
CHECK ("sales_count" IS NULL OR (typeof("sales_count") = 'integer' AND "sales_count" BETWEEN 0 AND 2147483647));
