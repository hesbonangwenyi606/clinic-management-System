BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "MpesaAttempt"
  ADD COLUMN "reviewedEvidenceId" UUID,
  ADD COLUMN "providerVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "exceptionReceipt" TEXT,
  ADD COLUMN "exceptionReceivedCents" INTEGER;

CREATE TABLE "MpesaReview" (
  "id" UUID PRIMARY KEY,
  "attemptId" UUID REFERENCES "MpesaAttempt"("id") ON DELETE RESTRICT,
  "actorId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
  "patientId" UUID,
  "kind" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "previousStatus" TEXT,
  "nextStatus" TEXT,
  "source" TEXT,
  "sourceReference" TEXT,
  "receipt" TEXT,
  "checkoutId" TEXT,
  "merchantId" TEXT,
  "receivedCents" INTEGER CHECK ("receivedCents" > 0),
  "occurredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "MpesaReview_attemptId_createdAt_idx" ON "MpesaReview"("attemptId", "createdAt");
CREATE INDEX "MpesaReview_actorId_idx" ON "MpesaReview"("actorId");
CREATE UNIQUE INDEX "MpesaAttempt_reviewedEvidenceId_key" ON "MpesaAttempt"("reviewedEvidenceId");
ALTER TABLE "MpesaAttempt" ADD CONSTRAINT "MpesaAttempt_reviewedEvidenceId_fkey"
  FOREIGN KEY ("reviewedEvidenceId") REFERENCES "MpesaReview"("id") ON DELETE RESTRICT;

ALTER TABLE "Visit" ADD COLUMN "intakeRequestHash" TEXT;

COMMIT;
