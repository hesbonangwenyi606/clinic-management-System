BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "MpesaAttempt"
  ADD COLUMN "operationId" UUID,
  ADD COLUMN "requestHash" TEXT,
  ADD COLUMN "reconciliationIssue" TEXT;

CREATE UNIQUE INDEX "MpesaAttempt_createdById_operationId_key"
  ON "MpesaAttempt"("createdById", "operationId");

CREATE UNIQUE INDEX "Payment_mpesa_reference_normalized_key"
  ON "Payment"(UPPER(BTRIM("reference"))) WHERE "method" = 'MPESA_RECORDED';

COMMIT;
