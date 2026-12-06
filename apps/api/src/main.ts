import 'reflect-metadata';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
dotenv.config({ path: resolve(process.cwd(), '../../.env') });
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { smtpConfiguration } from './auth/account-email.service';
import { configureApp } from './app.setup';
import { redisConfiguration } from './redis/redis-config';

async function bootstrap(): Promise<void> {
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

  if (process.env.NODE_ENV === 'production') {
    if (process.env.CMS_BACKGROUND_JOBS !== 'true')
      throw new Error('Production requires CMS_BACKGROUND_JOBS=true.');
    if (
      !process.env.CMS_MFA_KEY ||
      !/^[a-f\d]{64}$/i.test(process.env.CMS_MFA_KEY)
    )
      throw Error('CMS_MFA_KEY must be set for privileged authentication.');
    if (!smtpConfiguration())
      throw Error('Configure production SMTP and APP_PUBLIC_URL.');
  }
  const app = configureApp(await NestFactory.create(AppModule));
  app.enableShutdownHooks();
  await app.listen(port);
  console.log(`CMS API listening on http://localhost:${port}/api/v1`);
}

void bootstrap();
