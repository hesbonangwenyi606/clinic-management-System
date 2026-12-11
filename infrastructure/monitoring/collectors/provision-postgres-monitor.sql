\set ON_ERROR_STOP on
-- Run as the dedicated database administrator with psql -X -v ON_ERROR_STOP=1.
-- Supply expected_database as a psql variable and a protected hex password in
-- the CMS_POSTGRES_MONITOR_PASSWORD environment variable.
SELECT current_database() = :'expected_database'
  AND current_database() NOT IN ('postgres', 'template0', 'template1') AS expected \gset
\if :expected
\else
  SELECT 1 / 0;
\endif
BEGIN;
SET LOCAL log_statement = 'none';
SET LOCAL log_min_error_statement = 'panic';
SET LOCAL log_min_duration_statement = -1;
SET LOCAL log_min_duration_sample = -1;
SET LOCAL password_encryption = 'scram-sha-256';
\getenv monitor_password CMS_POSTGRES_MONITOR_PASSWORD
SELECT :'monitor_password' ~ '^[0-9a-f]{64,128}$' AS valid_password \gset
\if :valid_password
\else
  SELECT 1 / 0;
\endif
SELECT 'CREATE ROLE cms_monitor' WHERE NOT EXISTS (
  SELECT FROM pg_catalog.pg_roles WHERE rolname = 'cms_monitor'
) \gexec
ALTER ROLE cms_monitor LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION CONNECTION LIMIT 2 PASSWORD :'monitor_password';

-- Reject pre-existing memberships before granting access.
DO $$
BEGIN
  IF EXISTS (
    SELECT FROM pg_catalog.pg_auth_members
    WHERE member = 'cms_monitor'::regrole OR roleid = 'cms_monitor'::regrole
  ) THEN
    RAISE EXCEPTION 'Unexpected monitoring role membership';
  END IF;
END $$;
SELECT format('GRANT CONNECT ON DATABASE %I TO cms_monitor', current_database()) \gexec
CREATE SCHEMA IF NOT EXISTS cms_observability;
ALTER SCHEMA cms_observability OWNER TO CURRENT_USER;
REVOKE ALL ON SCHEMA cms_observability FROM PUBLIC;
GRANT USAGE ON SCHEMA cms_observability TO cms_monitor;
CREATE OR REPLACE FUNCTION cms_observability.database_stats()
RETURNS TABLE(metric text, value bigint)
LANGUAGE sql SECURITY DEFINER
SET search_path TO pg_catalog, pg_temp
AS $stats$
  SELECT 'cms_postgres_connections', count(*) FROM pg_stat_activity WHERE backend_type = 'client backend'
  UNION ALL SELECT 'cms_postgres_active_connections', count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active'
  UNION ALL SELECT 'cms_postgres_idle_connections', count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'idle'
  UNION ALL SELECT 'cms_postgres_max_connections', current_setting('max_connections')::bigint
  UNION ALL SELECT 'cms_postgres_long_transactions', count(*) FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '60 seconds'
  UNION ALL SELECT 'cms_postgres_lock_waits', count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'
  UNION ALL SELECT 'cms_postgres_deadlocks_total', deadlocks FROM pg_stat_database WHERE datname = current_database()
  UNION ALL SELECT 'cms_postgres_commits_total', xact_commit FROM pg_stat_database WHERE datname = current_database()
  UNION ALL SELECT 'cms_postgres_rollbacks_total', xact_rollback FROM pg_stat_database WHERE datname = current_database()
  UNION ALL SELECT 'cms_postgres_database_bytes', pg_database_size(current_database())
  UNION ALL SELECT 'cms_postgres_table_total_bytes', coalesce(sum(pg_total_relation_size(c.oid)), 0)::bigint
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r'
  UNION ALL SELECT 'cms_postgres_checkpoints_timed_total', checkpoints_timed FROM pg_stat_bgwriter
  UNION ALL SELECT 'cms_postgres_checkpoints_requested_total', checkpoints_req FROM pg_stat_bgwriter
  UNION ALL SELECT 'cms_postgres_is_replica', pg_is_in_recovery()::integer::bigint;
$stats$;
REVOKE ALL ON FUNCTION cms_observability.database_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cms_observability.database_stats() TO cms_monitor;
COMMIT;
