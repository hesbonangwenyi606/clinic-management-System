import { createServer, Server } from 'node:http';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { jobNames } from '../jobs/job-queue';
import { metricsAuthorized, renderMetrics } from './operational-metrics';

type Work = keyof typeof jobNames | 'unknown';

const jobStates = [
  'waiting',
  'active',
  'delayed',
  'completed',
  'failed',
] as const;

function workType(name: string) {
  if (name === jobNames.email) return 'email';
  if (name === jobNames.payments) return 'payments';
  return 'unknown';
}

function lastAge(date: Date | null, now: Date) {
  return date ? Math.max(0, (now.getTime() - date.getTime()) / 1e3) : 0;
}

export class WorkerMetrics {
  private server?: Server;
  private refreshTimer?: ReturnType<typeof setInterval>;
  private refreshing = false;
  private sampledAt = 0;
  private queueSample = '';
  private databaseSample = '';
  private readonly jobs = new Map<
    Work,
    {
      completed: number;
      failed: number;
      attempts: number;
      seconds: number;
      lastSuccess: number;
    }
  >();
  private stalled = 0;
  private redisFailures = 0;

  constructor(
    private readonly db: PrismaService,
    private readonly queue: Queue,
    private readonly redisReady: () => boolean,
  ) {}

  start() {
    if (!process.env.CMS_METRICS_TOKEN) return;
    this.server = createServer((request, response) => {
      if (
        request.method !== 'GET' ||
        request.url !== '/metrics' ||
        !metricsAuthorized(request.headers.authorization)
      ) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
      });
      response.end(this.render());
    });
    this.server.on('error', () => {
      // Binding failure is visible to Prometheus as a down target.
    });
    this.server.listen(
      9101,
      process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
    );
    void this.refresh();
    this.refreshTimer = setInterval(() => void this.refresh(), 30_000);
    this.refreshTimer.unref();
  }

  stop() {
    clearInterval(this.refreshTimer);
    this.server?.close();
    this.server?.closeAllConnections();
  }

  record(name: string, started: number, failed: boolean, retried: boolean) {
    const work = workType(name);
    const metric = this.jobs.get(work) ?? {
      completed: 0,
      failed: 0,
      attempts: 0,
      seconds: 0,
      lastSuccess: 0,
    };
    if (retried) metric.attempts++;
    if (failed) metric.failed++;
    else {
      metric.completed++;
      metric.lastSuccess = Date.now() / 1e3;
    }
    metric.seconds += (performance.now() - started) / 1e3;
    this.jobs.set(work, metric);
  }

  recordStall() {
    this.stalled++;
  }

  recordRedisFailure() {
    this.redisFailures++;
  }

  private render() {
    const samples = [
      renderMetrics().trimEnd(),
      `cms_worker_redis_ready ${Number(this.redisReady())}`,
      `cms_worker_sample_timestamp_seconds ${this.sampledAt}`,
      '# TYPE cms_worker_stalled_jobs_total counter',
      `cms_worker_stalled_jobs_total ${this.stalled}`,
      '# TYPE cms_worker_redis_failures_total counter',
      `cms_worker_redis_failures_total ${this.redisFailures}`,
      this.queueSample,
      this.databaseSample,
    ];
    for (const [name, property, type] of [
      ['completed_total', 'completed', 'counter'],
      ['failed_total', 'failed', 'counter'],
      ['retries_total', 'attempts', 'counter'],
      ['processing_seconds_total', 'seconds', 'counter'],
      ['last_success_timestamp_seconds', 'lastSuccess', 'gauge'],
    ] as const) {
      samples.push(`# TYPE cms_worker_job_${name} ${type}`);
      for (const [work, metric] of this.jobs)
        samples.push(
          `cms_worker_job_${name}{work="${work}"} ${metric[property]}`,
        );
    }
    return samples.filter(Boolean).join('\n') + '\n';
  }

  private async sampleQueue() {
    try {
      if (!this.redisReady()) throw new Error('Redis unavailable');
      const counts = await this.queue.getJobCounts(...jobStates);
      const [oldest] = await this.queue.getWaiting(0, 0);
      const age = oldest
        ? Math.max(0, (Date.now() - oldest.timestamp) / 1e3)
        : 0;
      this.queueSample = [
        'cms_worker_queue_sample_ok 1',
        ...jobStates.map(
          (state) =>
            `cms_worker_queue_jobs{state="${state}"} ${counts[state] ?? 0}`,
        ),
        `cms_worker_queue_oldest_waiting_age_seconds ${age}`,
      ].join('\n');
    } catch {
      this.queueSample = 'cms_worker_queue_sample_ok 0';
    }
  }

  private async sampleDatabase() {
    const now = new Date();
    try {
      const [email, exhausted, payments] = await this.db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SET LOCAL statement_timeout = '1500ms'`;
          return Promise.all([
            tx.authEmailOutbox.aggregate({
              where: {
                finishedAt: null,
                availableAt: { lte: now },
                expiresAt: { gt: now },
              },
              _count: { _all: true },
              _min: { availableAt: true },
            }),
            tx.authEmailOutbox.count({ where: { failed: true } }),
            tx.mpesaAttempt.groupBy({
              by: ['status'],
              where: {
                status: {
                  in: [
                    'INITIATING',
                    'PENDING',
                    'UNKNOWN',
                    'AWAITING_RECEIPT',
                    'VERIFIED_PENDING_POSTING',
                    'RECONCILIATION_REQUIRED',
                  ],
                },
              },
              _count: { _all: true },
              _min: { createdAt: true },
            }),
          ]);
        },
        { maxWait: 1500, timeout: 2500 },
      );
      this.databaseSample = [
        'cms_worker_database_sample_ok 1',
        `cms_email_ready_backlog ${email._count._all}`,
        `cms_email_oldest_ready_age_seconds ${lastAge(email._min.availableAt, now)}`,
        `cms_email_retained_exhausted ${exhausted}`,
        `cms_mpesa_oldest_unresolved_age_seconds ${Math.max(0, ...payments.map((row) => lastAge(row._min.createdAt, now)))}`,
        ...payments.map(
          (row) =>
            `cms_mpesa_unresolved{state="${row.status}"} ${row._count._all}`,
        ),
      ].join('\n');
    } catch {
      this.databaseSample = 'cms_worker_database_sample_ok 0';
    }
  }

  private async refresh() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      await Promise.all([this.sampleQueue(), this.sampleDatabase()]);
      this.sampledAt = Date.now() / 1e3;
    } finally {
      this.refreshing = false;
    }
  }
}
