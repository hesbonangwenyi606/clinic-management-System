SELECT current_database() = :'expected_database' AS is_expected \gset
\if :is_expected
\else
  \echo 'Connected to an unexpected database.'
  SELECT 1 / 0;
\endif

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL password_encryption = 'scram-sha-256';
SET LOCAL log_statement = 'none';
SET LOCAL log_min_error_statement = 'panic';
SET LOCAL log_min_duration_statement = -1;
SET LOCAL log_min_duration_sample = -1;
\getenv migrator_password CMS_MIGRATOR_PASSWORD
\getenv api_password CMS_API_PASSWORD
\getenv worker_password CMS_WORKER_PASSWORD
\getenv backup_password CMS_BACKUP_PASSWORD

SELECT format('CREATE ROLE %I', role_name)
FROM unnest(ARRAY['cms_schema_owner','cms_migrator','cms_api','cms_worker','cms_backup']) AS role_name
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role_name)
\gexec

ALTER ROLE cms_schema_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD NULL;
ALTER ROLE cms_migrator LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD :'migrator_password';
ALTER ROLE cms_api LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD :'api_password';
ALTER ROLE cms_worker LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD :'worker_password';
ALTER ROLE cms_backup LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD :'backup_password';

-- Reject pre-existing memberships rather than accidentally inheriting an operator's role.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_auth_members m
    JOIN pg_roles member ON member.oid = m.member
    JOIN pg_roles parent ON parent.oid = m.roleid
    WHERE member.rolname IN ('cms_api','cms_worker','cms_backup','cms_schema_owner')
       OR (member.rolname = 'cms_migrator' AND parent.rolname <> 'cms_schema_owner')
       OR parent.rolname IN ('cms_api','cms_worker','cms_backup','cms_migrator')
       OR (parent.rolname = 'cms_schema_owner' AND member.rolname <> 'cms_migrator')
  ) THEN
    RAISE EXCEPTION 'Unexpected membership for a dedicated CMS role. Review grants before continuing.';
  END IF;
END $$;

GRANT cms_schema_owner TO cms_migrator WITH ADMIN FALSE;
GRANT cms_schema_owner TO cms_migrator WITH INHERIT FALSE;
GRANT cms_schema_owner TO cms_migrator WITH SET TRUE;
SELECT format('ALTER ROLE cms_migrator IN DATABASE %I SET role = cms_schema_owner', current_database()) \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC, cms_api, cms_worker, cms_migrator, cms_backup', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO cms_api, cms_worker, cms_migrator, cms_backup', current_database()) \gexec
SELECT format('ALTER ROLE %I IN DATABASE %I SET statement_timeout = %L',
              runtime_role, current_database(), timeout_value)
FROM (VALUES ('cms_api', '30s'), ('cms_worker', '30s')) AS settings(runtime_role, timeout_value)
\gexec
SELECT format('ALTER ROLE %I IN DATABASE %I SET idle_in_transaction_session_timeout = %L',
              runtime_role, current_database(), '30s')
FROM unnest(ARRAY['cms_api','cms_worker']) AS runtime_role
\gexec

-- Move ownership only within this dedicated database and schema.
ALTER SCHEMA public OWNER TO cms_schema_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC, cms_api, cms_worker, cms_migrator, cms_backup;
GRANT USAGE ON SCHEMA public TO cms_api, cms_worker, cms_backup;

SELECT format('ALTER TABLE %I.%I OWNER TO cms_schema_owner', ns.nspname, c.relname)
FROM pg_class c
JOIN pg_namespace ns ON ns.oid = c.relnamespace
JOIN pg_roles owner ON owner.oid = c.relowner
WHERE ns.nspname = 'public' AND c.relkind IN ('r','p') AND owner.rolname = :'legacy_owner'
\gexec

SELECT format('ALTER SEQUENCE %I.%I OWNER TO cms_schema_owner', ns.nspname, c.relname)
FROM pg_class c
JOIN pg_namespace ns ON ns.oid = c.relnamespace
JOIN pg_roles owner ON owner.oid = c.relowner
WHERE ns.nspname = 'public' AND c.relkind = 'S' AND owner.rolname = :'legacy_owner'
\gexec

SELECT format('ALTER TYPE %I.%I OWNER TO cms_schema_owner', ns.nspname, t.typname)
FROM pg_type t
JOIN pg_namespace ns ON ns.oid = t.typnamespace
JOIN pg_roles owner ON owner.oid = t.typowner
WHERE ns.nspname = 'public' AND t.typtype = 'e' AND owner.rolname = :'legacy_owner'
\gexec

DO $$
BEGIN
  IF EXISTS (
    SELECT FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = 'public' AND c.relkind IN ('r','p','S')
      AND c.relowner <> 'cms_schema_owner'::regrole
  ) OR EXISTS (
    SELECT FROM pg_type t JOIN pg_namespace ns ON ns.oid = t.typnamespace
    WHERE ns.nspname = 'public' AND t.typtype = 'e'
      AND t.typowner <> 'cms_schema_owner'::regrole
  ) THEN
    RAISE EXCEPTION 'Unexpected ownership in public. For a legacy CMS database, specify CMS_LEGACY_OWNER.';
  END IF;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM cms_backup;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM cms_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO cms_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_schema_owner IN SCHEMA public
  GRANT SELECT ON TABLES TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_schema_owner IN SCHEMA public
  GRANT SELECT ON SEQUENCES TO cms_backup;

COMMIT;
