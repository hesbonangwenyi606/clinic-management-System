\set ON_ERROR_STOP on

DO $$
BEGIN
  IF current_database() !~ '_test$' THEN
    RAISE EXCEPTION 'Query plans require a disposable _test database';
  END IF;
END $$;

SET statement_timeout = '20s';
EXPLAIN (ANALYZE, BUFFERS)
WITH candidates AS MATERIALIZED (
  SELECT id FROM "Visit"
  WHERE "arrivedAt" >= TIMESTAMP '2025-01-09 21:00:00'
    AND "arrivedAt" < TIMESTAMP '2025-01-16 21:00:00'
  ORDER BY "arrivedAt", id LIMIT 5001
), sizes AS (
  SELECT COUNT(*)::int AS "visitCount" FROM candidates
)
SELECT sizes."visitCount", CASE WHEN sizes."visitCount" <= 5000 THEN (
  SELECT COUNT(*)::int
  FROM (
    SELECT 1 FROM candidates
    CROSS JOIN LATERAL (
      SELECT 1 FROM "WorkflowEvent" WHERE "visitId" = candidates.id
      UNION ALL
      SELECT 1 FROM "CareEntry" WHERE "visitId" = candidates.id
    ) AS records
    LIMIT 50001
  ) AS bounded_records
) ELSE 0 END AS "eventCount"
FROM sizes;

EXPLAIN (ANALYZE, BUFFERS)
SELECT id, "createdAt", action, "entityId"
FROM "AuditLog" WHERE action = 'CHART_VIEWED'
ORDER BY "createdAt" DESC, id DESC LIMIT 51;
