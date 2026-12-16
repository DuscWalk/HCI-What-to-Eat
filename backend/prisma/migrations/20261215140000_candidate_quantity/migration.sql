-- B candidates: portions chosen with the −/+ stepper (1..9). Existing rows keep one portion.
ALTER TABLE "candidates" ADD COLUMN "quantity" INTEGER NOT NULL DEFAULT 1 CHECK ("quantity" BETWEEN 1 AND 9);
