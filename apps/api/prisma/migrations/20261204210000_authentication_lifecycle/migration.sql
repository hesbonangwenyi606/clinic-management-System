BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TYPE "AuthEmailPurpose" AS ENUM ('INVITATION', 'VERIFY', 'RESET');
ALTER TABLE "User"
  ADD COLUMN "temporaryPasswordClaimedAt" TIMESTAMP(3),
  ADD COLUMN "emailVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "pendingEmail" TEXT,
  ADD COLUMN "invitationPending" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "mfaSecret" TEXT,
  ADD COLUMN "mfaEnrolledAt" TIMESTAMP(3),
  ADD COLUMN "mfaChallengeHash" TEXT,
  ADD COLUMN "mfaLastStep" INTEGER,
  ADD COLUMN "mfaRecoveryHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
-- Outstanding six-digit setup credentials must be reissued by an administrator.
UPDATE "User"
SET "temporaryPasswordExpiresAt" = TIMESTAMP '1970-01-01',
    "sessionVersion" = "sessionVersion" + 1
WHERE "temporaryPasswordExpiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC');
-- Existing permanent-password sign-in remains available. Link recovery requires actual proof of mailbox control.
CREATE TABLE "AuthEmailToken" (
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "purpose" "AuthEmailPurpose" NOT NULL,
  "digest" TEXT NOT NULL UNIQUE,
  "email" TEXT NOT NULL,
  "sessionVersion" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("userId","purpose")
);
COMMIT;
