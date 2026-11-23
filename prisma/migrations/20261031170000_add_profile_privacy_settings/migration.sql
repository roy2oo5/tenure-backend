ALTER TABLE "profiles"
ADD COLUMN "show_distance_and_area" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "show_gender_wise_ratings" BOOLEAN NOT NULL DEFAULT false;
