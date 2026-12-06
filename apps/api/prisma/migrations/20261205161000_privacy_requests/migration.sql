BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TYPE "PrivacyRequestCategory" AS ENUM ('ACCESS', 'COPY', 'CORRECTION', 'RESTRICTION', 'ERASURE');
CREATE TYPE "PrivacyRequestStatus" AS ENUM ('RECEIVED', 'IN_REVIEW', 'COMPLETED', 'DECLINED');

CREATE TABLE "PrivacyRequest" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "category" "PrivacyRequestCategory" NOT NULL,
    "status" "PrivacyRequestStatus" NOT NULL DEFAULT 'RECEIVED',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedById" UUID NOT NULL,
    "reviewedById" UUID,
    "identityVerifiedAt" TIMESTAMP(3),
    "resolutionSummary" VARCHAR(500),
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PrivacyRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PrivacyRequest_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PrivacyRequest_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PrivacyRequest_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PrivacyRequest_closed_fields_check" CHECK (
      ("status" IN ('COMPLETED', 'DECLINED') AND "completedAt" IS NOT NULL AND "reviewedById" IS NOT NULL AND length(btrim("resolutionSummary")) > 0 AND "resolutionSummary" IS NOT NULL)
      OR ("status" IN ('RECEIVED', 'IN_REVIEW') AND "completedAt" IS NULL AND "resolutionSummary" IS NULL)
    ),
    CONSTRAINT "PrivacyRequest_completed_identity_check" CHECK ("status" <> 'COMPLETED' OR "identityVerifiedAt" IS NOT NULL)
);

CREATE INDEX "PrivacyRequest_patientId_receivedAt_id_idx" ON "PrivacyRequest"("patientId", "receivedAt", "id");

COMMIT;
