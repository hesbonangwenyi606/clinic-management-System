import {
  Injectable,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { boundedInteger } from '../redis/redis-config';

function runtimeDatabaseUrl() {
  const configured = process.env.DATABASE_URL;
  if (!configured) return undefined;
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
  }
  const worker = process.env.CMS_PROCESS_KIND === 'worker';
  const limit = boundedInteger(
    worker ? 'CMS_WORKER_DB_POOL_SIZE' : 'CMS_DB_POOL_SIZE',
    worker ? 4 : 8,
    1,
    32,
  );
  const timeout = boundedInteger('CMS_DB_POOL_TIMEOUT_SECONDS', 5, 1, 30);
  url.searchParams.set('connection_limit', String(limit));
  url.searchParams.set('pool_timeout', String(timeout));
  return url.toString();
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnApplicationShutdown
{
  constructor() {
    super({ datasourceUrl: runtimeDatabaseUrl() });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    if (process.env.NODE_ENV === 'production') {
      const expected =
        process.env.CMS_PROCESS_KIND === 'worker' ? 'cms_worker' : 'cms_api';
      const [role] = await this.$queryRaw<
        { name: string; restricted: boolean }[]
      >`
        SELECT current_user::text AS name,
          NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolreplication)
          AND NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_auth_members WHERE member = pg_roles.oid
          )
          AND NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_database
            WHERE datname = current_database() AND datdba = pg_roles.oid
          )
          AND NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_namespace
            WHERE nspname = 'public' AND nspowner = pg_roles.oid
          )
          AND NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_class
            WHERE oid = 'public."AuditLog"'::regclass AND relowner = pg_roles.oid
          )
          AND NOT has_database_privilege(current_user, current_database(), 'CREATE')
          AND NOT has_schema_privilege(current_user, 'public', 'CREATE')
          AND NOT has_table_privilege(current_user, 'public."AuditLog"', 'UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
          AND NOT has_any_column_privilege(current_user, 'public."AuditLog"', 'UPDATE,REFERENCES')
          AND NOT has_column_privilege(current_user, 'public."User"', 'id', 'UPDATE')
          AND has_table_privilege(current_user, 'public."AuditLog"', 'INSERT')
          AS restricted
        FROM pg_catalog.pg_roles WHERE rolname = current_user
      `;
      if (role?.name !== expected || !role.restricted)
        throw new Error(
          'Database runtime role or audit privileges are unsafe.',
        );
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
