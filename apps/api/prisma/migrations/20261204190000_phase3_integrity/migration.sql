BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep the preflight consistent with the data present at migration time.
LOCK TABLE "Admission", "Bed", "Visit" IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Admission" a JOIN "Visit" v ON v.id = a."visitId"
    JOIN "Bed" b ON b.id = a."bedId"
    WHERE a."dischargedAt" IS NULL
      AND (v."archivedAt" IS NOT NULL OR v.status IN ('CANCELLED','COMPLETED','DISCHARGED')
        OR v.type <> 'INPATIENT' OR NOT b.active)
  ) THEN
    RAISE EXCEPTION 'Phase 3 preflight: resolve incompatible active admissions before retrying';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "Admission" a JOIN "Visit" v ON v.id = a."visitId"
    WHERE a."dischargedAt" IS NULL GROUP BY v."patientId" HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Phase 3 preflight: resolve multiple active admissions for a patient before retrying';
  END IF;
  IF EXISTS (SELECT 1 FROM "Admission" WHERE "dischargedAt" < "admittedAt") THEN
    RAISE EXCEPTION 'Phase 3 preflight: review admission and discharge timestamps before retrying';
  END IF;
END $$;

ALTER TABLE "Admission" ADD CONSTRAINT "Admission_discharge_chronology"
  CHECK ("dischargedAt" IS NULL OR "dischargedAt" >= "admittedAt");
ALTER TABLE "WorkflowEvent"
  DROP CONSTRAINT "WorkflowEvent_visitId_fkey",
  ADD CONSTRAINT "WorkflowEvent_visitId_fkey" FOREIGN KEY ("visitId")
    REFERENCES "Visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Legacy movements remain unchanged. Only new dispenses create a typed link.
ALTER TABLE "StockMovement" ADD COLUMN "prescriptionId" UUID;
CREATE UNIQUE INDEX "StockMovement_prescriptionId_key" ON "StockMovement"("prescriptionId");
ALTER TABLE "StockMovement"
  ADD CONSTRAINT "StockMovement_prescriptionId_fkey" FOREIGN KEY ("prescriptionId")
    REFERENCES "Prescription"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "StockMovement_dispense_negative"
    CHECK ("prescriptionId" IS NULL OR "quantity" < 0);
COMMIT;
