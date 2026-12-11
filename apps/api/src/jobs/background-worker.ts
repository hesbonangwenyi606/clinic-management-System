import {
  OnApplicationBootstrap,
  OnModuleDestroy,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { AccountEmailService } from '../auth/account-email.service';
import { MpesaService } from '../mpesa/mpesa.module';
import { requestCorrelation } from '../prisma/audit-event';
import { PrismaService } from '../prisma/prisma.service';
import { WorkerMetrics } from '../health/worker-metrics';
import {
  boundedInteger,
  redisClient,
  redisConfiguration,
} from '../redis/redis-config';
import { jobNames, queueName } from './job-queue';

@Injectable()
export class BackgroundWorker
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(BackgroundWorker.name);
  private readonly config = redisConfiguration();
  private producer?: ReturnType<typeof redisClient>;
  private consumer?: ReturnType<typeof redisClient>;
  private queue?: Queue;
  private worker?: Worker;
  private timer?: ReturnType<typeof setTimeout>;
  private registering?: Promise<void>;
  private stopping = false;
  private paymentRunning = false;
  private metrics?: WorkerMetrics;

  constructor(
    private readonly email: AccountEmailService,
    private readonly mpesa: MpesaService,
    private readonly db: PrismaService,
  ) {}

  onApplicationBootstrap() {
    const config = this.config;
    if (!config || process.env.CMS_BACKGROUND_JOBS !== 'true')
      throw new Error(
        'The worker requires Redis and CMS_BACKGROUND_JOBS=true.',
      );
    const concurrency = boundedInteger('CMS_WORKER_CONCURRENCY', 2, 1, 8);
    const schedules = [
      {
        name: jobNames.email,
        every: boundedInteger('CMS_EMAIL_SWEEP_MS', 2000, 1000, 60_000),
      },
      {
        name: jobNames.payments,
        every: boundedInteger('CMS_PAYMENT_SWEEP_MS', 15_000, 5000, 120_000),
      },
    ];
    const prefix = `${config.namespace}:jobs`;
    this.producer = redisClient(config, 'producer');
    this.consumer = redisClient(config, 'worker');
    this.queue = new Queue(queueName, { connection: this.producer, prefix });
    this.queue.on('error', () => this.metrics?.recordRedisFailure());
    this.worker = new Worker(
      queueName,
      async (job) => {
        const correlationId = randomUUID();
        const started = performance.now();
        let failed = false;
        try {
          await requestCorrelation.run(correlationId, async () => {
            if (job.name === jobNames.email) await this.email.processPending(2);
            else if (job.name === jobNames.payments) {
              if (this.paymentRunning) return;
              this.paymentRunning = true;
              try {
                await this.mpesa.reconcilePending();
              } finally {
                this.paymentRunning = false;
              }
            } else throw new Error('Unknown background job.');
          });
        } catch {
          failed = true;
          this.logger.warn({ event: 'background-job-failed', correlationId });
          throw new Error('Scheduled work failed.');
        } finally {
          this.metrics?.record(job.name, started, failed, job.attemptsMade > 0);
        }
      },
      { connection: this.consumer, prefix, concurrency },
    );
    this.metrics = new WorkerMetrics(
      this.db,
      this.queue,
      () =>
        this.producer?.status === 'ready' && this.consumer?.status === 'ready',
    );
    this.metrics.start();
    this.worker.on('error', () => this.metrics?.recordRedisFailure());
    this.worker.on('stalled', () => this.metrics?.recordStall());

    const register = async () => {
      try {
        if (this.producer?.status !== 'ready') return;
        for (const { name, every } of schedules) {
          if (this.stopping) break;
          const existing = await this.queue!.getJobScheduler(name);
          if (Number(existing?.every) !== every) {
            await this.queue!.upsertJobScheduler(
              name,
              { every },
              {
                name,
                data: {},
                opts: {
                  attempts: 3,
                  backoff: { type: 'exponential', delay: 2000 },
                  removeOnComplete: { age: 3600, count: 200 },
                  removeOnFail: { age: 86_400, count: 200 },
                },
              },
            );
          }
        }
      } catch {
        this.logger.warn('Background schedules are temporarily unavailable.');
      } finally {
        if (!this.stopping)
          this.timer = setTimeout(() => {
            this.registering = register();
          }, 5000);
      }
    };
    this.registering = register();
  }

  async onModuleDestroy() {
    this.stopping = true;
    this.metrics?.stop();
    clearTimeout(this.timer);
    await this.registering;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const close = async () => {
        await this.worker?.close();
        await this.queue?.close();
      };
      await Promise.race([
        close(),
        new Promise<void>((resolve) => {
          deadline = setTimeout(() => {
            this.logger.warn('Worker shutdown exceeded its drain window.');
            resolve();
          }, 80000);
        }),
      ]);
    } finally {
      clearTimeout(deadline);
      this.producer?.disconnect();
      this.consumer?.disconnect();
    }
  }
}
