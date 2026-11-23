ALTER TABLE "profiles"
ALTER COLUMN "show_gender_wise_ratings" SET DEFAULT false;

UPDATE "profiles"
SET "show_gender_wise_ratings" = false;
