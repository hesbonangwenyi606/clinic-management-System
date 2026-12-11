\set ON_ERROR_STOP on
SET statement_timeout = '3s';
SELECT metric || ' ' || value
FROM cms_observability.database_stats()
ORDER BY metric;
