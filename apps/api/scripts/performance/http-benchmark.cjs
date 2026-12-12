const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { setTimeout: delay } = require('node:timers/promises');
const { PrismaClient } = require('@prisma/client');

function configuredUrl(name) {
  try {
    return new URL(process.env[name]);
  } catch {
    throw new Error(`${name} must contain a valid URL.`);
  }
}

assert.equal(process.env.CMS_TEST_DATABASE, 'true');
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.MPESA_ENVIRONMENT, 'disabled');
const local = new Set(['localhost', '127.0.0.1']);
const database = configuredUrl('DATABASE_URL');
assert.ok(local.has(database.hostname));
assert.match(database.pathname, /_test$/);
const target = configuredUrl('CMS_BENCH_API_ORIGIN');
assert.ok(local.has(target.hostname));
assert.equal(target.protocol, 'http:');
assert.ok(target.port);
assert.equal(target.href, target.origin + '/');

const cookie = process.env.CMS_BENCH_SESSION_COOKIE;
assert.ok(
  cookie?.startsWith('cms_session='),
  'A synthetic session is required.',
);
const scenarios = {
  session: '/auth/me',
  directory: '/patients?page=1&pageSize=25',
  search: '/patients?search=Synthetic&page=1&pageSize=25',
  visits: '/visits?page=1&pageSize=25',
  chart: '/workflows/chart/:id',
  laboratory: '/operations/labs?page=1&pageSize=25',
  pharmacy: '/operations/prescriptions?page=1&pageSize=25',
  beds: '/workflows/beds',
  financial: '/operations/reports?from=2025-01-10&to=2025-01-16',
  flow: '/operations/patient-flow?from=2025-01-10&to=2025-01-16',
  audit: '/operations/audit-events',
  portal: '/operations/portal',
  export: '/privacy/patients/:id/export',
};
const scenario = process.env.CMS_BENCH_HTTP_SCENARIO ?? 'directory';
const readMix = [
  'directory',
  'visits',
  'chart',
  'laboratory',
  'pharmacy',
  'search',
  'directory',
  'beds',
  'audit',
  'financial',
  'flow',
];
const operations = scenario === 'clinic-read-mix' ? readMix : [scenario];
const routes = Object.fromEntries(
  operations.map((operation) => {
    assert.ok(Object.hasOwn(scenarios, operation), 'Unknown HTTP scenario.');
    const route = scenarios[operation];
    if (!route.includes(':id')) return [operation, route];
    const id = process.env.CMS_BENCH_RECORD_ID ?? '';
    assert.match(id, /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
    return [operation, route.replace(':id', id)];
  }),
);

const stages = (process.env.CMS_BENCH_HTTP_STAGES ?? '5,10,25')
  .split(',')
  .map(Number);
assert.ok(stages.length <= 5);
assert.ok(
  stages.every(
    (n, i) =>
      Number.isInteger(n) &&
      n >= 1 &&
      n <= 50 &&
      (i === 0 || n > stages[i - 1]),
  ),
);
const seconds = Number(process.env.CMS_BENCH_SECONDS ?? 5);
assert.ok(Number.isInteger(seconds) && seconds >= 2 && seconds <= 120);
const period = Number(process.env.CMS_BENCH_HTTP_PERIOD_MS ?? 500);
assert.ok(Number.isInteger(period) && period >= 500 && period <= 10000);

async function request(operation) {
  const response = await fetch(new URL('/api/v1' + routes[operation], target), {
    headers: { Cookie: cookie },
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  });
  return {
    status: response.status,
    bytes: (await response.arrayBuffer()).byteLength,
  };
}

function percentiles(samples) {
  samples.sort((a, b) => a - b);
  const percentile = (p) => {
    const sample = samples[Math.ceil(p * samples.length) - 1];
    return sample === undefined ? null : Number(sample.toFixed(2));
  };
  return {
    p50Ms: percentile(0.5),
    p90Ms: percentile(0.9),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
    maxMs: percentile(1),
  };
}

async function sample(concurrency) {
  const latencies = [];
  const successes = [];
  const counts = { success: 0, rateLimited: 0, errors: 0 };
  let bytes = 0;
  const byOperation = {};
  const start = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async (_, lane) => {
      let nextOperation = lane;
      await delay((lane * period) / concurrency);
      while (performance.now() < start + seconds * 1000) {
        const operation = operations[nextOperation++ % operations.length];
        const resultCounts = (byOperation[operation] ??= {
          success: 0,
          rateLimited: 0,
          errors: 0,
        });
        const before = performance.now();
        try {
          const result = await request(operation);
          if (result.status === 429) {
            counts.rateLimited++;
            resultCounts.rateLimited++;
          } else if (result.status >= 200 && result.status < 300) {
            counts.success++;
            resultCounts.success++;
            bytes += result.bytes;
            successes.push(performance.now() - before);
          } else {
            counts.errors++;
            resultCounts.errors++;
          }
        } catch {
          counts.errors++;
          resultCounts.errors++;
        }
        const elapsed = performance.now() - before;
        latencies.push(elapsed);
        await delay(Math.max(0, period - elapsed));
      }
    }),
  );
  const total = latencies.length;
  const elapsedSeconds = (performance.now() - start) / 1000;
  console.log(
    JSON.stringify({
      scenario,
      concurrency,
      elapsedSeconds: Number(elapsedSeconds.toFixed(2)),
      attempts: total,
      ...counts,
      allAttempts: percentiles(latencies),
      successfulAttempts: percentiles(successes),
      attemptsPerSecond: Number((total / elapsedSeconds).toFixed(2)),
      errorRate: total ? counts.errors / total : null,
      decodedSuccessBytes: bytes,
      byOperation,
    }),
  );
  return counts.errors === 0 && counts.success > 0;
}

async function main() {
  const db = new PrismaClient();
  try {
    const [row] = await db.$queryRaw`SELECT current_database() AS name`;
    assert.equal('/' + row.name, database.pathname);
  } finally {
    await db.$disconnect();
  }
  for (const operation of Object.keys(routes)) {
    const warmup = await request(operation);
    assert.ok(
      warmup.status === 429 || (warmup.status >= 200 && warmup.status < 300),
      `Synthetic warmup failed for ${operation} (HTTP ${warmup.status}).`,
    );
  }
  for (const concurrency of stages) {
    if (!(await sample(concurrency))) process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(
    error instanceof assert.AssertionError
      ? error.message
      : 'HTTP benchmark failed. Check the isolated database, server and synthetic session.',
  );
  process.exitCode = 1;
});
