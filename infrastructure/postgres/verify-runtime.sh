#!/bin/sh
set -eu
[ "${CMS_TEST_DATABASE:-}" = true ] || exit 1
database=${CMS_EXPECTED_DATABASE:?Set CMS_EXPECTED_DATABASE}
case "$database" in
  *_test) ;;
  *) echo 'Verify runtime grants only against a disposable _test database.' >&2; exit 1 ;;
esac

db() {
  psql --no-psqlrc --no-password --quiet --no-align --tuples-only \
    --dbname "$database" --set ON_ERROR_STOP=1 --set VERBOSITY=verbose "$@"
}

denied() {
  if result=$(db -c "BEGIN; $1; ROLLBACK;" 2>&1); then
    printf 'Unexpected allowed operation: %s\n' "$2" >&2
    exit 1
  fi
  case "$result" in
    *42501*) ;;
    *) printf 'Expected permission denial for: %s\n' "$2" >&2; exit 1 ;;
  esac
}

for identity in cms_api cms_worker; do
  PGUSER=$identity
  export PGUSER
  if [ "$identity" = cms_api ]; then
    PGPASSWORD=$(cat "${CMS_API_PASSWORD_FILE:?Set CMS_API_PASSWORD_FILE}")
  else
    PGPASSWORD=$(cat "${CMS_WORKER_PASSWORD_FILE:?Set CMS_WORKER_PASSWORD_FILE}")
  fi
  export PGPASSWORD
  actual=$(db -c 'SELECT current_database(), current_user, session_user')
  [ "$actual" = "$database|$identity|$identity" ] || exit 1

  db -c 'BEGIN;
    INSERT INTO "AuditLog" (id, action, "entityType", "entityId", "actorType", outcome)
      VALUES (gen_random_uuid(), $$CMS_TEST_INSERT$$, $$Fixture$$, $$test$$, $$SYSTEM$$, $$SUCCESS$$)
      RETURNING id;
    ROLLBACK;' >/dev/null
  denied 'UPDATE "AuditLog" SET action = $$blocked$$ WHERE false' 'audit update'
  denied 'DELETE FROM "AuditLog" WHERE false' 'audit delete'
  denied 'TRUNCATE "AuditLog"' 'audit truncate'
  denied 'ALTER TABLE "AuditLog" DISABLE TRIGGER ALL' 'audit alter'
  denied 'DROP TABLE "AuditLog"' 'audit drop'
  denied 'UPDATE "User" SET id = gen_random_uuid() WHERE false' 'audit attribution through User primary key cascade'
  denied 'CREATE TABLE public.cms_abuse_test (id integer)' 'schema DDL'
  denied 'CREATE TEMP TABLE cms_abuse_test (id integer)' 'temporary DDL'
  denied 'SET ROLE cms_schema_owner' 'owner escalation'
  denied 'SET ROLE cms_migrator' 'migration escalation'
  denied 'SELECT 1 FROM "_prisma_migrations" LIMIT 1' 'migration history'
  if [ "$identity" = cms_api ]; then
    db -c 'SELECT action FROM "AuditLog" LIMIT 1' >/dev/null
    denied 'SELECT sealed FROM "AuthEmailOutbox" LIMIT 1' 'API outbox envelope read'
  else
    denied 'SELECT action FROM "AuditLog" LIMIT 1' 'worker audit history read'
    denied 'SELECT "passwordHash", "mfaSecret" FROM "User" LIMIT 1' 'worker credential read'
    denied 'UPDATE "User" SET active = false WHERE false' 'worker staff administration'
    denied 'SELECT 1 FROM "CareEntry" LIMIT 1' 'worker clinical note read'
  fi
  printf 'Verified restricted SQL operations for %s.\n' "$identity"
done

PGUSER=cms_backup
PGPASSWORD=$(cat "${CMS_BACKUP_PASSWORD_FILE:?Set CMS_BACKUP_PASSWORD_FILE}")
export PGUSER PGPASSWORD
actual=$(db -c "SELECT current_database(), current_user, has_table_privilege('cms_backup', 'public.\"AuditLog\"', 'SELECT'), has_table_privilege('cms_backup', 'public.\"AuditLog\"', 'UPDATE'), (SELECT rolsuper OR rolcreaterole OR rolcreatedb FROM pg_roles WHERE rolname = current_user)")
[ "$actual" = "$database|cms_backup|t|f|f" ] || { echo 'Backup role is not read-only or is unexpectedly privileged.' >&2; exit 1; }
denied 'UPDATE "AuditLog" SET action = $$blocked$$ WHERE false' 'backup role write denial'
denied 'CREATE TABLE public.cms_backup_abuse_test (id integer)' 'backup role schema DDL'
printf 'Verified read-only backup identity for %s.\n' "$database"
