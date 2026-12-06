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
  }

  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
