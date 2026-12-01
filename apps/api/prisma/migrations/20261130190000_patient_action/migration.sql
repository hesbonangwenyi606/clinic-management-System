CREATE TYPE "PatientAction" AS ENUM ('EMERGENCY', 'URGENT', 'ROUTINE');

ALTER TABLE "Patient" ADD COLUMN "patientAction" "PatientAction";
