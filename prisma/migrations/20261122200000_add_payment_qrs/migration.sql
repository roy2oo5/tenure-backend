CREATE TABLE "payment_qrs" (
    "id" SERIAL NOT NULL,
    "owner_id" INTEGER NOT NULL,
    "image_url" TEXT NOT NULL,
    "qr_payload" TEXT NOT NULL,
    "source_app" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payment_qrs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "payment_qrs_owner_id_created_at_idx"
ON "payment_qrs"("owner_id", "created_at");

ALTER TABLE "payment_qrs"
ADD CONSTRAINT "payment_qrs_owner_id_fkey"
FOREIGN KEY ("owner_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
