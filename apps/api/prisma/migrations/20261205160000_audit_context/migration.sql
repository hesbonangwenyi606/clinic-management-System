BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "AuditLog"
  ALTER COLUMN "userId" DROP NOT NULL,
  ADD COLUMN "actorType" TEXT,
  ADD COLUMN "outcome" TEXT,
  ADD COLUMN "correlationId" UUID,
  ADD COLUMN "patientId" UUID,
  ADD COLUMN "changedFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "previousRoles" "UserRole"[] NOT NULL DEFAULT ARRAY[]::"UserRole"[],
  ADD COLUMN "resultingRoles" "UserRole"[] NOT NULL DEFAULT ARRAY[]::"UserRole"[],
  ADD CONSTRAINT "AuditLog_actor_shape_check" CHECK (
    "actorType" IS NULL OR
    ("actorType" IN ('EMPLOYEE', 'PATIENT') AND "userId" IS NOT NULL) OR
    ("actorType" IN ('SYSTEM', 'PROVIDER', 'UNAUTHENTICATED') AND "userId" IS NULL)
  ),
  ADD CONSTRAINT "AuditLog_outcome_check" CHECK ("outcome" IN ('SUCCESS', 'FAILURE', 'DENIED'));
CREATE INDEX "AuditLog_createdAt_id_idx" ON "AuditLog" ("createdAt", "id");
CREATE INDEX "AuditLog_action_createdAt_id_idx" ON "AuditLog" ("action", "createdAt", "id");
COMMIT;
