import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { Queue } from 'bullmq';
import { redisClient, redisConfiguration } from '../redis/redis-config';
import { queueName } from './job-queue';

import { loadSecretFiles } from '../config/runtime-environment';

if (process.env.NODE_ENV !== 'production')
  dotenv.config({ path: resolve(process.cwd(), '../../.env') });

async function main() {
  loadSecretFiles(['CMS_REDIS_URL']);
  const config = redisConfiguration();
  if (!config) throw new Error('Redis configuration is required.');
  const connection = redisClient(config, 'producer');
  try {
    const connected = await new Promise<boolean>((resolve) => {
      const deadline = setTimeout(() => resolve(false), 1500);
      connection.once('ready', () => {
        clearTimeout(deadline);
        resolve(true);
      });
    });
    if (!connected) throw new Error('Redis connection timed out.');
    const queue = new Queue(queueName, {
      connection,
      prefix: `${config.namespace}:jobs`,
    });
    queue.on('error', () => undefined);
    try {
      const [jobs, workers] = await Promise.all([
        queue.getJobCounts(
          'waiting',
          'active',
          'delayed',
          'failed',
          'completed',
        ),
        queue.getWorkersCount(),
      ]);
      console.log(JSON.stringify({ redis: 'ready', workers, jobs }));
    } finally {
      await queue.close();
    }
  } finally {
    connection.disconnect();
  }
}

void main().catch(() => {
  console.error('Background queue status is unavailable.');
  process.exitCode = 1;
});
