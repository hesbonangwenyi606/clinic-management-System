import 'reflect-metadata';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { OperationalLogger } from './health/operational-logger';
import { NestFactory } from '@nestjs/core';
import { AccountEmailModule } from './auth/account-email.module';
import { BackgroundWorker } from './jobs/background-worker';
import { MpesaDomainModule } from './mpesa/mpesa.module';
import { PrismaModule } from './prisma/prisma.module';

import {
  loadSecretFiles,
  validateProductionEnvironment,
} from './config/runtime-environment';

if (process.env.NODE_ENV !== 'production')
  dotenv.config({ path: resolve(process.cwd(), '../../.env') });
process.env.CMS_PROCESS_KIND = 'worker';

@Module({
  imports: [PrismaModule, AccountEmailModule, MpesaDomainModule],
  providers: [BackgroundWorker],
})
class WorkerModule {}

async function bootstrap() {
  try {
    loadSecretFiles();
    validateProductionEnvironment('worker');
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : 'Invalid worker configuration.',
    );
    process.exitCode = 1;
    return;
  }
  const context = await NestFactory.createApplicationContext(WorkerModule, {
    abortOnError: false,
    logger:
      process.env.NODE_ENV === 'production'
        ? new OperationalLogger('worker')
        : undefined,
  });
  context.enableShutdownHooks();
}

void bootstrap().catch(() => {
  console.error(
    'Background worker could not start. Check configuration and dependencies.',
  );
  process.exit(1);
});
