\set ON_ERROR_STOP on
\getenv test_database CMS_TEST_DATABASE
SELECT :'test_database' = 'true' AS test_database_enabled \gset
\if :test_database_enabled
\else
DO $$ BEGIN RAISE EXCEPTION 'Set CMS_TEST_DATABASE=true for synthetic performance fixtures'; END $$;
\endif
BEGIN;
DO $$
BEGIN
  IF current_database() !~ '_test$' OR EXISTS (SELECT 1 FROM "User") THEN
    RAISE EXCEPTION 'Performance fixtures require an empty disposable database ending in _test';
  END IF;
END
$$;
CREATE FUNCTION pg_temp.fixture_id(kind text, row_number integer)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT md5(kind || row_number)::uuid
$$;
INSERT INTO "User" ("id", "email", "passwordHash", "firstName", "lastName", "role", "updatedAt")
VALUES (pg_temp.fixture_id('actor', 1), 'performance@example.test', 'login-disabled-fixture', 'Synthetic', 'Reviewer', 'SUPER_ADMIN', CURRENT_TIMESTAMP);
INSERT INTO "Patient" ("id", "firstName", "lastName", "createdAt", "updatedAt")
SELECT pg_temp.fixture_id('patient', i), 'Synthetic', 'Patient ' || i, timestamp '2025-01-01' + i * interval '5 minutes', CURRENT_TIMESTAMP
FROM generate_series(1, :patients) AS i;
INSERT INTO "Visit" ("id", "patientId", "createdById", "type", "status", "reason", "arrivedAt", "createdAt", "updatedAt")
SELECT pg_temp.fixture_id('visit', i), pg_temp.fixture_id('patient', ((i - 1) % :patients) + 1), pg_temp.fixture_id('actor', 1),
       'OUTPATIENT', (CASE WHEN i % 10 < 8 THEN 'COMPLETED' ELSE 'REGISTERED' END)::"VisitStatus",
       'Synthetic encounter', timestamp '2025-01-01' + i * interval '5 minutes',
       timestamp '2025-01-01' + i * interval '5 minutes', CURRENT_TIMESTAMP
FROM generate_series(1, :visits) AS i;
INSERT INTO "AuditLog" ("id", "userId", "action", "entityType", "entityId", "actorType", "outcome", "createdAt")
SELECT pg_temp.fixture_id('audit', i), pg_temp.fixture_id('actor', 1), 'CHART_VIEWED', 'Visit',
       pg_temp.fixture_id('visit', ((i - 1) % :visits) + 1), 'EMPLOYEE', 'SUCCESS',
       timestamp '2025-01-01' + i * interval '3 minutes'
FROM generate_series(1, :audits) AS i;
INSERT INTO "WorkflowEvent" ("id", "visitId", "toStatus", "changedById", "changedAt")
SELECT pg_temp.fixture_id('workflow', i), pg_temp.fixture_id('visit', ((i - 1) % :visits) + 1),
       CASE WHEN i <= :visits THEN 'REGISTERED'::"VisitStatus" ELSE 'COMPLETED'::"VisitStatus" END,
       pg_temp.fixture_id('actor', 1), timestamp '2025-01-01' + i * interval '5 minutes'
FROM generate_series(1, :visits * 2) AS i;
INSERT INTO "CareEntry" ("id", "visitId", "department", "summary", "details", "recordedBy", "createdAt")
SELECT pg_temp.fixture_id('care', i), pg_temp.fixture_id('visit', i), 'CLINICAL', 'Synthetic note', '{}',
       pg_temp.fixture_id('actor', 1), timestamp '2025-01-01' + i * interval '5 minutes'
FROM generate_series(1, :visits, 2) AS i;
INSERT INTO "StockItem" ("id", "name", "batch", "quantity", "expiresAt")
SELECT pg_temp.fixture_id('stock', i), 'Synthetic stock ' || (i % 100), 'Fixture ' || i,
       CASE WHEN i % 100 = 0 THEN 5 ELSE 100 END, timestamp '2050-01-01'
FROM generate_series(1, :stocks) AS i;
INSERT INTO "Prescription" ("id", "visitId", "stockItemId", "quantity", "instructions", "prescribedBy", "dispensedBy", "dispensedAt", "createdAt")
SELECT pg_temp.fixture_id('prescription', i), pg_temp.fixture_id('visit', i), pg_temp.fixture_id('stock', (i % :stocks) + 1),
       1, 'Synthetic instruction', pg_temp.fixture_id('actor', 1), pg_temp.fixture_id('actor', 1),
       timestamp '2025-01-01' + i * interval '5 minutes', timestamp '2025-01-01' + i * interval '5 minutes'
FROM generate_series(1, :visits, 3) AS i;
INSERT INTO "Invoice" ("id", "visitId", "description", "amountCents", "createdBy", "createdAt")
SELECT pg_temp.fixture_id('invoice', i), pg_temp.fixture_id('visit', i), 'Synthetic invoice', 10000,
       pg_temp.fixture_id('actor', 1), timestamp '2025-01-01' + i * interval '5 minutes'
FROM generate_series(1, :visits, 2) AS i;
INSERT INTO "Payment" ("id", "invoiceId", "amountCents", "method", "reference", "recordedBy", "createdAt")
SELECT pg_temp.fixture_id('payment', i), pg_temp.fixture_id('invoice', i), 9000, 'CASH', 'SYN-PERF-' || i,
       pg_temp.fixture_id('actor', 1), timestamp '2025-01-01' + i * interval '5 minutes'
FROM generate_series(1, :visits, 4) AS i;
COMMIT;
ANALYZE;
