BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "MpesaAttempt"
ADD COLUMN "reconciliationAfter" TIMESTAMP(3);

CREATE INDEX "MpesaAttempt_status_reconciliationAfter_idx"
ON "MpesaAttempt"("status", "reconciliationAfter");

COMMIT;
