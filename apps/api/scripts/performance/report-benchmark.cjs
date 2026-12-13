const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { cpus, totalmem } = require('node:os');
const { performance, monitorEventLoopDelay } = require('node:perf_hooks');
const { PrismaClient } = require('@prisma/client');
const { OperationalReportsService } = require(
  process.env.CMS_BENCH_REPORT_SOURCE ??
    '../../src/reports/operational-reports.service.ts',
);

const target = new URL(process.env.DATABASE_URL);
assert.equal(process.env.CMS_TEST_DATABASE, 'true');
assert.match(target.pathname, /_test$/);
assert.ok(['127.0.0.1', 'localhost'].includes(target.hostname));

const db = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
// Time one warm request separately so concurrent queries never share a timer.
async function profileFlow(period) {
  const stages = { engineQueryMs: 0, queryCount: 0 };
  let tracing = true;
  db.$on('query', ({ duration }) => {
    if (tracing) {
      stages.engineQueryMs += duration;
      stages.queryCount++;
    }
  });
  const probe = new OperationalReportsService({
    $transaction: (callback, options) => {
      const start = performance.now();
      return db.$transaction(async (tx) => {
        const entered = performance.now();
        stages.checkoutAndBeginMs = entered - start;
        let loaded;
        const result = await callback(
          new Proxy(tx, {
            get(target, key) {
              if (key !== '$queryRaw') return target[key];
              return async (...args) => {
                const rows = await target.$queryRaw(...args);
                if (!loaded) {
                  loaded = performance.now();
                  stages.preflightMs = loaded - entered;
                }
                return rows;
              };
            },
          }),
        );
        stages.loadAndHydrateMs = performance.now() - loaded;
        return result;
      }, options);
    },
  });
  const result = await probe.patientFlow(actor, period);
  tracing = false;
  const before = performance.now();
  const bytes = Buffer.byteLength(JSON.stringify(result));
  stages.serializeMs = performance.now() - before;
  console.log(
    JSON.stringify({
      flowProfile: stages,
      bytes,
      visits: result.visits.length,
    }),
  );
}
const reports = new OperationalReportsService(db);
const actor = {
  sub: createHash('md5').update('actor1').digest('hex'),
  role: 'SUPER_ADMIN',
};

const concurrency = Number(process.env.CMS_BENCH_CONCURRENCY ?? 5);
const durationMs = Number(process.env.CMS_BENCH_SECONDS ?? 5) * 1_000;
assert.ok(
  Number.isSafeInteger(concurrency) && concurrency >= 1 && concurrency <= 25,
);
assert.ok(
  Number.isFinite(durationMs) && durationMs >= 1_000 && durationMs <= 30_000,
);

function percentile(ordered, p) {
  return Number((ordered[Math.ceil(p * ordered.length) - 1] ?? 0).toFixed(2));
}

async function measure(workflow, run) {
  await run();
  const samples = [];
  const cpuBefore = process.cpuUsage();
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  const startedAt = performance.now();
  let errors = 0;
  let bytes = 0;
  let maxRssBytes = 0;
  let peakDatabaseConnections = 0;
  const monitoredConnections = async () => {
    const [row] = await db.$queryRaw`
      SELECT count(*)::int AS count
      FROM pg_stat_activity
      WHERE datname = current_database()
    `;
    peakDatabaseConnections = Math.max(peakDatabaseConnections, row.count);
  };
  const sampler = setInterval(() => {
    void monitoredConnections().catch(() => {});
  }, 500);
  try {
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (performance.now() < startedAt + durationMs) {
          const before = performance.now();
          try {
            const result = await run();
            bytes += Buffer.byteLength(JSON.stringify(result));
          } catch {
            errors++;
          }
          samples.push(performance.now() - before);
          maxRssBytes = Math.max(maxRssBytes, process.memoryUsage.rss());
        }
      }),
    );
  } finally {
    clearInterval(sampler);
    loop.disable();
  }
  const elapsedMs = performance.now() - startedAt;
  const cpu = process.cpuUsage(cpuBefore);
  samples.sort((left, right) => left - right);
  console.log(
    JSON.stringify({
      workflow,
      concurrency,
      elapsedMs: Math.round(elapsedMs),
      attempts: samples.length,
      errors,
      p50Ms: percentile(samples, 0.5),
      p95Ms: percentile(samples, 0.95),
      p99Ms: percentile(samples, 0.99),
      requestsPerSecond: Number(
        ((samples.length * 1_000) / elapsedMs).toFixed(2),
      ),
      meanResultBytes: Math.round(bytes / Math.max(1, samples.length - errors)),
      nodeCpuMs: Math.round((cpu.user + cpu.system) / 1_000),
      maxRssBytes,
      peakDatabaseConnections,
      eventLoopDelayP99Ms: Number((loop.percentile(99) / 1_000_000).toFixed(2)),
    }),
  );
  if (errors) process.exitCode = 1;
}

async function main() {
  const [database] = await db.$queryRaw`
    SELECT current_database() AS name, version() AS version,
           current_setting('max_connections') AS "maxConnections",
           current_setting('shared_buffers') AS "sharedBuffers"
  `;
  assert.equal(database.name, target.pathname.slice(1));
  const [patients, visits, auditEvents, stockItems] = await Promise.all([
    db.patient.count(),
    db.visit.count(),
    db.auditLog.count(),
    db.stockItem.count(),
  ]);
  assert.ok(patients && visits && auditEvents && stockItems);
  console.log(
    JSON.stringify({
      dataset: { patients, visits, auditEvents, stockItems },
      node: process.version,
      cpuCount: cpus().length,
      memoryBytes: totalmem(),
      postgres: database.version,
      maxConnections: database.maxConnections,
      sharedBuffers: database.sharedBuffers,
      measuredLayer: 'service and PostgreSQL including JSON serialization',
    }),
  );
  const period = { from: '2025-01-10', to: '2025-01-16' };
  const financial = await reports.reports(actor, period);
  const flow = await reports.patientFlow(actor, period);
  const { generatedAt: _generatedAt, ...summary } = financial;
  const hash = (result) =>
    createHash('sha256').update(JSON.stringify(result)).digest('hex');
  console.log(
    JSON.stringify({
      resultSignatures: {
        financial: hash({
          ...summary,
          stockAlerts: summary.stockAlerts.toSorted((a, b) =>
            a.id.localeCompare(b.id),
          ),
          drugUsage: summary.drugUsage.map(({ stockItemId, name, _sum }) => ({
            stockItemId,
            name,
            quantity: _sum.quantity,
          })),
        }),
        flow: hash(flow),
      },
    }),
  );
  await profileFlow(period);
  await measure('financial report', () => reports.reports(actor, period));
  await measure('patient flow report', () =>
    reports.patientFlow(actor, period),
  );
  await measure('audit lookup', () =>
    db.auditLog.findMany({
      where: { action: 'CHART_VIEWED' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 51,
      select: { id: true, createdAt: true, action: true, entityId: true },
    }),
  );
}

main()
  .catch(() => {
    console.error('Performance fixture or query failed.');
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
