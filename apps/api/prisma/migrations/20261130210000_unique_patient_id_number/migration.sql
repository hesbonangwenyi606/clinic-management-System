BEGIN;

UPDATE "Patient" SET "idNumber" = NULLIF(UPPER(BTRIM("idNumber")), '');
CREATE UNIQUE INDEX "Patient_idNumber_key" ON "Patient"("idNumber");

COMMIT;
