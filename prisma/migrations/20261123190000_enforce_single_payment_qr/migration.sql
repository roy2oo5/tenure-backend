-- Keep only the newest QR for users who uploaded more than one before the
-- single-active-QR rule was introduced.
DELETE FROM "payment_qrs" AS older
USING "payment_qrs" AS newer
WHERE older."owner_id" = newer."owner_id"
  AND (
    older."created_at" < newer."created_at"
    OR (older."created_at" = newer."created_at" AND older."id" < newer."id")
  );

DROP INDEX IF EXISTS "payment_qrs_owner_id_created_at_idx";

CREATE UNIQUE INDEX "payment_qrs_owner_id_key"
ON "payment_qrs"("owner_id");
