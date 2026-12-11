CREATE FUNCTION pg_temp.fixture(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE
AS $$ SELECT ('70000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

BEGIN;
INSERT INTO "User" (id,email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES
  (pg_temp.fixture(1),'recovery@example.invalid','synthetic-unusable-password-hash','Synthetic','Operator','SUPER_ADMIN',now());
INSERT INTO "Patient" (id,"firstName","lastName","updatedAt") VALUES
  (pg_temp.fixture(2),'Synthetic','Recovery',now());
INSERT INTO "Visit" (id,"patientId",type,status,reason,"createdById","updatedAt") VALUES
  (pg_temp.fixture(3),pg_temp.fixture(2),'INPATIENT','ADMITTED','Synthetic recovery visit',pg_temp.fixture(1),now());
INSERT INTO "WorkflowEvent" (id,"visitId","fromStatus","toStatus",note,"changedById") VALUES
  (pg_temp.fixture(22),pg_temp.fixture(3),'REGISTERED','ADMITTED','Synthetic visit history',pg_temp.fixture(1));
INSERT INTO "CareEntry" (id,"visitId",department,summary,details,"recordedBy") VALUES
  (pg_temp.fixture(4),pg_temp.fixture(3),'CLINICAL','Synthetic clinical note','{"sentinel":true}',pg_temp.fixture(1));
INSERT INTO "LabOrder" (id,"visitId","testName",status,result,"requestedBy","resultedBy","resultedAt") VALUES
  (pg_temp.fixture(5),pg_temp.fixture(3),'Synthetic laboratory result','RESULTED','Synthetic value',pg_temp.fixture(1),pg_temp.fixture(1),now());
INSERT INTO "RecordAmendment" (id,"careEntryId","labOrderId",text,reason,"recordedBy") VALUES
  (pg_temp.fixture(6),pg_temp.fixture(4),NULL,'Synthetic clinical amendment','Rehearsal',pg_temp.fixture(1)),
  (pg_temp.fixture(7),NULL,pg_temp.fixture(5),'Synthetic laboratory amendment','Rehearsal',pg_temp.fixture(1));
INSERT INTO "StockItem" (id,name,batch,"expiresAt",quantity) VALUES
  (pg_temp.fixture(8),'Synthetic stock','synthetic-batch',now()+interval '1 year',7);
INSERT INTO "Prescription" (id,"visitId","stockItemId",quantity,instructions,"prescribedBy","dispensedBy","dispensedAt") VALUES
  (pg_temp.fixture(9),pg_temp.fixture(3),pg_temp.fixture(8),2,'Synthetic instructions',pg_temp.fixture(1),pg_temp.fixture(1),now());
INSERT INTO "StockMovement" (id,"stockItemId","prescriptionId",quantity,reason,"recordedBy") VALUES
  (pg_temp.fixture(10),pg_temp.fixture(8),pg_temp.fixture(9),-2,'DISPENSE',pg_temp.fixture(1));
INSERT INTO "Invoice" (id,"visitId",description,"amountCents","createdBy") VALUES
  (pg_temp.fixture(11),pg_temp.fixture(3),'Synthetic invoice',18000,pg_temp.fixture(1));
INSERT INTO "Payment" (id,"invoiceId","amountCents",method,reference,"recordedBy") VALUES
  (pg_temp.fixture(12),pg_temp.fixture(11),4000,'CASH','synthetic-reversed-reference',pg_temp.fixture(1)),
  (pg_temp.fixture(13),pg_temp.fixture(11),7000,'MPESA_RECORDED','synthetic-current-reference',pg_temp.fixture(1));
INSERT INTO "PaymentReversal" (id,"paymentId",reason,"recordedBy") VALUES
  (pg_temp.fixture(14),pg_temp.fixture(12),'Synthetic reversal',pg_temp.fixture(1));
INSERT INTO "Bed" (id,ward,name) VALUES (pg_temp.fixture(15),'Synthetic ward','Synthetic bed');
INSERT INTO "Admission" (id,"visitId","bedId","clinicianId") VALUES
  (pg_temp.fixture(16),pg_temp.fixture(3),pg_temp.fixture(15),pg_temp.fixture(1));
INSERT INTO "AdmissionEvent" (id,"admissionId",action,details,"recordedBy") VALUES
  (pg_temp.fixture(17),pg_temp.fixture(16),'ADMITTED','Synthetic admission',pg_temp.fixture(1));
INSERT INTO "AuditLog" (id,"userId",action,"entityType","entityId","actorType",outcome,"patientId") VALUES
  (pg_temp.fixture(18),pg_temp.fixture(1),'RECOVERY_TEST','Patient',pg_temp.fixture(2),'EMPLOYEE','SUCCESS',pg_temp.fixture(2));
INSERT INTO "PrivacyRequest" (id,"patientId",category,"receivedById","updatedAt") VALUES
  (pg_temp.fixture(19),pg_temp.fixture(2),'COPY',pg_temp.fixture(1),now());
INSERT INTO "MpesaAttempt" (id,"invoiceId","createdById",phone,amount,"tokenHash","checkoutId",status,"reconciliationAfter","updatedAt") VALUES
  (pg_temp.fixture(20),pg_temp.fixture(11),pg_temp.fixture(1),'synthetic-phone',180,'synthetic-token-hash','synthetic-provider-checkout','PENDING',now(),now());
INSERT INTO "MpesaReview" (id,"attemptId","actorId","patientId",kind,reason) VALUES
  (pg_temp.fixture(21),pg_temp.fixture(20),pg_temp.fixture(1),pg_temp.fixture(2),'SYNTHETIC_REVIEW','Synthetic recovery');
COMMIT;
