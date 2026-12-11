import 'reflect-metadata';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
if (process.env.NODE_ENV !== 'production')
  dotenv.config({ path: resolve(process.cwd(), '../../.env') });
import { NestFactory } from '@nestjs/core';
import { OperationalLogger } from './health/operational-logger';
import { AppModule } from './app.module';
import {
  loadSecretFiles,
  validateProductionEnvironment,
} from './config/runtime-environment';
import { configureApp } from './app.setup';
import { redisConfiguration } from './redis/redis-config';

async function bootstrap(): Promise<void> {
  process.env.CMS_PROCESS_KIND = 'api';
  loadSecretFiles();
  validateProductionEnvironment('api');
  const port = Number(process.env.CMS_API_PORT ?? 3001);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('CMS_API_PORT must be a valid TCP port.');
  }

  if (
    (process.env.NODE_ENV === 'production' ||
      process.env.CMS_BACKGROUND_JOBS === 'true') &&
    !redisConfiguration()
  )
    throw new Error('CMS_REDIS_URL and CMS_REDIS_NAMESPACE are required.');

  const production = process.env.NODE_ENV === 'production';
  const app = configureApp(
    await NestFactory.create(AppModule, {
      abortOnError: false,
      logger: production ? new OperationalLogger('api') : undefined,
    }),
  );
  app.enableShutdownHooks();
  await app.listen(port);
}

void bootstrap().catch(() => {
  console.error(
    'CMS API could not start. Check configuration and dependencies.',
  );
  process.exit(1);
});
