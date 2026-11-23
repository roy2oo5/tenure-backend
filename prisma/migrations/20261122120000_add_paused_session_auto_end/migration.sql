ALTER TABLE "sessions"
ADD COLUMN "pause_auto_end_at" TIMESTAMP(3);

UPDATE "sessions"
SET "pause_auto_end_at" = CURRENT_TIMESTAMP + INTERVAL '8 hours'
WHERE "status" IN ('PAUSED', 'RESUME_REQUESTED')
  AND "ended_at" IS NULL;

CREATE INDEX "sessions_pause_auto_end_at_idx"
ON "sessions"("pause_auto_end_at");
