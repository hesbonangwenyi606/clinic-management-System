BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TYPE "AuthEmailWorkKind" AS ENUM ('REQUEST', 'LINK', 'PASSWORD_CHANGED');

CREATE TABLE "AuthEmailOutbox" (
  "id" UUID NOT NULL,
  "kind" "AuthEmailWorkKind" NOT NULL,
  "purpose" "AuthEmailPurpose",
  "userId" UUID,
  "correlationId" UUID,
  "sealed" TEXT,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "claimId" UUID,
  "finishedAt" TIMESTAMP(3),
  "failed" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "AuthEmailOutbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuthEmailOutbox_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AuthEmailOutbox_work_shape_check" CHECK (
    ("kind" = 'REQUEST' AND "purpose" IS NOT NULL AND "userId" IS NULL) OR
    ("kind" = 'LINK' AND "purpose" IS NOT NULL AND "userId" IS NOT NULL) OR
    ("kind" = 'PASSWORD_CHANGED' AND "purpose" IS NULL AND "userId" IS NOT NULL)
  ),
  CONSTRAINT "AuthEmailOutbox_finished_shape_check" CHECK (
    ("finishedAt" IS NULL AND "sealed" IS NOT NULL AND NOT "failed") OR
    ("finishedAt" IS NOT NULL AND "sealed" IS NULL AND "claimId" IS NULL)
  )
);
CREATE INDEX "AuthEmailOutbox_userId_idx" ON "AuthEmailOutbox"("userId");
CREATE INDEX "AuthEmailOutbox_finishedAt_availableAt_id_idx" ON "AuthEmailOutbox"("finishedAt", "availableAt", "id");
CREATE INDEX "AuthEmailOutbox_expiresAt_id_idx" ON "AuthEmailOutbox"("expiresAt", "id");

COMMIT;
