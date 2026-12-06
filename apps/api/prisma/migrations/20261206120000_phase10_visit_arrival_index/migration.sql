BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE INDEX "Visit_arrivedAt_id_idx" ON "Visit" ("arrivedAt", "id");
COMMIT;
