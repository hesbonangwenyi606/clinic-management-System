// Only the disposable launcher creates this fixture. Never persist HTTP bodies.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const {
  readFileSync,
  statfsSync,
  writeFileSync,
  existsSync,
} = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');
const { JwtService } = require('@nestjs/jwt');
const { PrismaClient } = require('@prisma/client');
const { Queue } = require('bullmq');
const { issueSession } = require('../../dist/auth/session');
const { queueName } = require('../../dist/jobs/job-queue');
const {
  redisClient,
  redisConfiguration,
} = require('../../dist/redis/redis-config');
const env = process.env;
const database = new URL(env.DATABASE_URL);
assert.equal(env.NODE_ENV, 'test');
assert.equal(env.CMS_TEST_DATABASE, 'true');
assert.equal(env.MPESA_ENVIRONMENT, 'disabled');
assert.match(database.pathname, /^\/cms_perf_[a-f0-9]{12}_test$/);
assert.equal(database.hostname, '127.0.0.1');
assert.equal(
  env.CMS_REDIS_NAMESPACE,
  'perf-' + database.pathname.slice(10, -5),
);
assert.match(env.CMS_REDIS_URL, /^redis:\/\/127\.0\.0\.1:\d+$/);
for (const origin of [env.CMS_BENCH_API_ORIGIN, env.CMS_TEST_INBOX_URL])
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const users = Number(env.CMS_BENCH_HTTP_STAGES);
const seconds = Number(env.CMS_BENCH_SECONDS);
assert.ok(
  [5, 10, 25, 50].includes(users) &&
    Number.isInteger(seconds) &&
    seconds >= 30 &&
    seconds <= 1800,
);
const db = new PrismaClient();
const jwt = new JwtService({ secret: env.JWT_SECRET });
const redis = redisClient(redisConfiguration(), 'worker');
const queue = new Queue(queueName, {
  connection: redis,
  prefix: env.CMS_REDIS_NAMESPACE + ':jobs',
});
const stats = {},
  audits = new Map(),
  peaks = {};
let stop = false,
  deadline,
  unexpected = 0,
  samples = 0;
function readProbe(name) {
  const { at, ...sample } = JSON.parse(
    readFileSync(env.CMS_BENCH_DIR + '/' + name + '.json', 'utf8'),
  );
  assert.ok(Date.now() - at < 5000, 'Stale process sample');
  return sample;
}
const reportWindow = '?from=2025-01-10&to=2025-01-16';
const roles = [
  'RECEPTIONIST',
  'CLINICIAN_1',
  'LAB_TECHNICIAN',
  'PHARMACIST',
  'CASHIER',
];
const expected = {
  register: 'PATIENT_CREATED',
  visit: 'VISIT_CREATED',
  note: 'CARE_RECORDED',
  order: 'LAB_REQUESTED',
  result: 'LAB_RESULTED',
  rx: 'PRESCRIPTION_CREATED',
  dispense: 'PRESCRIPTION_DISPENSED',
  adjust: 'STOCK_ADJUSTED',
  invoice: 'INVOICE_CREATED',
  payment: 'PAYMENT_RECORDED',
  chart: 'CHART_VIEWED',
};
async function call(actor, key, path, body) {
  const row = (stats[key] ??= {
    ok: 0,
    limited: 0,
    validation: 0,
    conflict: 0,
    errors: {},
    ms: [],
  });
  const start = performance.now();
  let status = 0;
  try {
    const response = await fetch(env.CMS_BENCH_API_ORIGIN + '/api/v1/' + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      method: body ? 'POST' : 'GET',
      headers: {
        Cookie: actor.cookie,
        Origin: env.CMS_WEB_ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    status = response.status;
    const renewal = response.headers
      .getSetCookie()
      .find((c) => c.startsWith('cms_session='));
    if (renewal) actor.cookie = renewal.split(';')[0];
    const data = await response.json();
    if (key === 'denied' && status === 403) {
      row.denied = 1;
      return;
    }
    if (response.ok && key !== 'invalid') {
      row.ok++;
      if (expected[key])
        audits.set(response.headers.get('x-request-id'), [
          actor.id,
          expected[key],
        ]);
      return data;
    }
    if (status === 429) row.limited++;
    else if (status === 400 && key === 'invalid') row.validation++;
    else if (
      status === 409 &&
      data.message ===
        'Another user changed this record. Refresh and try again.'
    )
      row.conflict++;
    else throw Error();
  } catch {
    row.errors[status] = (row.errors[status] ?? 0) + 1;
    if (++unexpected >= 5) stop = true;
  } finally {
    row.ms.push(performance.now() - start);
  }
}
async function actorFor(role) {
  const user = await db.user.create({
    data: {
      role,
      additionalRoles: role === 'CASHIER' ? ['ACCOUNTANT'] : [],
      email: randomUUID() + '@example.test',
      passwordHash: 'disabled',
      firstName: 'Synthetic',
      lastName: 'Staff',
      mfaEnrolledAt: new Date(),
      emailVerifiedAt: new Date(),
    },
  });
  const session = await issueSession(jwt, {
    sub: user.id,
    sessionVersion: user.sessionVersion,
    mfa: true,
  });
  return {
    id: user.id,
    email: user.email,
    cookie: 'cms_session=' + session.token,
  };
}
async function staff(actor, index, team) {
  const role = index % 5;
  await delay(index * 45);
  let cycle = 0;
  while (!stop && Date.now() < deadline) {
    const id = randomUUID();
    const op = (key, path, body) =>
      call(actor, key, 'operations/' + path, body);
    if (role === 0) {
      if (!cycle && index === 0) {
        await op('denied', 'stock/' + team.stock + '/movements', {
          quantity: 100,
          reason: 'Unauthorized sentinel',
        });
        await call(actor, 'invalid', 'patients', {
          firstName: '',
          lastName: 'Invalid',
        });
      }
      await call(
        actor,
        'search',
        'patients?search=Synthetic&page=1&pageSize=25',
      );
      const patient = await call(actor, 'register', 'patients', {
        firstName: 'Synthetic',
        lastName: 'Reception',
        idNumber: id,
      });
      if (patient) {
        const visit = await call(actor, 'visit', 'visits', {
          patientId: patient.id,
          type: 'OUTPATIENT',
          reason: 'Synthetic ' + id,
        });
        if (visit) {
          team.visits.push(visit.id);
          team.billing.push(visit.id);
        }
      }
    } else if (role === 1) {
      const visitId = team.visits.shift();
      await call(actor, 'beds', 'workflows/beds');
      if (visitId) {
        await call(actor, 'chart', 'workflows/chart/' + visitId);
        await op('note', 'care', {
          visitId,
          department: 'CLINICAL',
          summary: 'Synthetic ' + id,
          details: { plan: 'Review' },
        });
        const lab = await op('order', 'labs', {
          visitId,
          testName: 'Synthetic ' + id,
        });
        if (lab) team.labs.push(lab.id);
        const rx = await op('rx', 'prescriptions', {
          visitId,
          stockItemId: team.stock,
          quantity: 1,
          instructions: 'Synthetic ' + id,
        });
        if (rx) team.rx.push(rx.id);
      }
    } else if (role === 2) {
      await op('labs', 'labs?page=1&pageSize=25');
      if (team.labs.length)
        await op('result', 'labs/' + team.labs.shift() + '/result', {
          result: 'Synthetic ' + id,
        });
    } else if (role === 3) {
      await op('pharmacy', 'prescriptions?page=1&pageSize=25');
      if (team.rx.length) {
        await op(
          'dispense',
          'prescriptions/' + team.rx.shift() + '/dispense',
          {},
        );
        await op('adjust', 'stock/' + team.stock + '/movements', {
          quantity: 1,
          reason: 'Synthetic ' + id,
        });
      }
    } else {
      if (team.billing.length) {
        const invoice = await op('invoice', 'invoices', {
          visitId: team.billing.shift(),
          description: 'Synthetic ' + id,
          amountCents: 10000,
        });
        if (invoice)
          await op('payment', 'invoices/' + invoice.id + '/payments', {
            method: 'CASH',
            amountCents: 10000,
            reference: 'PERF-' + id,
          });
      }
      if (cycle % 4 === 0) await op('flow', 'patient-flow' + reportWindow);
      else if (cycle % 4 === 2) await op('financial', 'reports' + reportWindow);
      else await op('billing', 'invoices?page=1&pageSize=25');
    }
    cycle++;
    await delay(3500 + Math.random() * 3000);
  }
}
async function sample() {
  const disk = statfsSync('.');
  const available = Number(
    readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)/)[1],
  );
  if (available < 1500000 || disk.bavail * disk.bsize < 4 * 2 ** 30) {
    stop = true;
    return;
  }
  const [pg] =
    await db.$queryRaw`SELECT count(*)::int connections, count(*) FILTER (WHERE wait_event_type='Lock')::int locks,pg_database_size(current_database())::float8 bytes,
 (SELECT COALESCE(EXTRACT(EPOCH FROM now()-min(queued))*1000,0)::float8 FROM (
   SELECT "availableAt" AS queued FROM "AuthEmailOutbox" WHERE "finishedAt" IS NULL
   UNION ALL SELECT "createdAt" FROM "MpesaAttempt" WHERE status='PENDING'
 ) work) AS "pendingMs" FROM pg_stat_activity WHERE datname=current_database()`;
  const counts = await queue.getJobCounts('waiting', 'active', 'failed');
  const [oldest] = await queue.getWaiting(0, 0);
  const redisBytes = Number(
    (await redis.info('memory')).match(/used_memory:(\d+)/)[1],
  );
  for (const [key, value] of Object.entries({
    ...pg,
    ...counts,
    redisBytes,
    oldestMs: oldest ? Date.now() - oldest.timestamp : 0,
  }))
    peaks[key] = Math.max(peaks[key] ?? 0, value);
  samples++;
  return pg.bytes;
}
async function main() {
  const [target] = await db.$queryRaw`SELECT current_database() AS name`;
  assert.equal(target.name, database.pathname.slice(1));
  assert.equal(await db.user.count(), 1);
  const actors = await Promise.all(
    Array.from({ length: users }, (_, i) => actorFor(roles[i % 5])),
  );
  const teams = await Promise.all(
    Array.from({ length: users / 5 }, async (_, i) => {
      const item = await db.stockItem.create({
        data: {
          name: 'Synthetic ' + i,
          batch: randomUUID(),
          quantity: 500,
          reorderLevel: 10,
          expiresAt: new Date('2050-01-01'),
        },
      });
      return { stock: item.id, visits: [], labs: [], rx: [], billing: [] };
    }),
  );
  const receipts = [];
  const [wal] = await db.$queryRaw`SELECT pg_current_wal_lsn()::text AS start`;
  const initial = await sample();
  assert.ok(!stop);
  const start = Date.now();
  deadline = start + seconds * 1000;
  const background = async () => {
    if (env.CMS_BENCH_RESTART === 'true') {
      await delay(10000);
      writeFileSync(env.CMS_BENCH_DIR + '/ready', '');
      for (let i = 0; !existsSync(env.CMS_BENCH_DIR + '/stopped'); i++) {
        assert.ok(i < 150);
        await delay(200);
      }
    }
    // Rotate recovery recipients and leave time for the last sweep to finish.
    do {
      const recipient = actors[receipts.length % actors.length];
      await call(recipient, 'email', 'auth/password-recovery', {
        email: recipient.email,
      });
      const receipt = 'SYN' + randomUUID().replaceAll('-', '').slice(0, 15);
      receipts.push(receipt);
      await db.mpesaAttempt.create({
        data: {
          checkoutId: 'perf-' + randomUUID(),
          callbackReceipt: receipt,
          callbackResultCode: 0,
          amount: 100,
          phone: '254700000001',
          status: 'PENDING',
          pendingPatient: {
            firstName: 'Synthetic',
            lastName: 'Reconciliation',
          },
          createdById: actors[0].id,
          tokenHash: randomUUID(),
          updatedAt: new Date(Date.now() - 20000),
        },
      });
      if (Date.now() + 150000 >= deadline) break;
      for (let i = 0; i < 60 && !stop; i++) await delay(2000);
    } while (!stop);
  };
  let observerMs = 0;
  const monitor = async () => {
    while (!stop && Date.now() < deadline) {
      await delay(2000);
      const tick = performance.now();
      await sample();
      observerMs += performance.now() - tick;
    }
  };
  await Promise.all([
    monitor(),
    background(),
    ...actors.map((a, i) => staff(a, i, teams[Math.floor(i / 5)])),
  ]);
  const elapsed = (Date.now() - start) / 1000;
  const [end] =
    await db.$queryRaw`SELECT pg_wal_lsn_diff(pg_current_wal_lsn(),${wal.start}::pg_lsn)::float8 AS bytes`;
  let total = 0,
    ok = 0;
  for (const row of Object.values(stats)) {
    row.ms.sort((a, b) => a - b);
    row.p95Ms = Math.round(row.ms[Math.ceil(row.ms.length * 0.95) - 1]);
    total += row.ms.length;
    ok += row.ok;
    delete row.ms;
  }
  console.log(
    JSON.stringify({
      users,
      seconds,
      elapsed,
      stats,
      unexpected,
      total,
      ok,
      successPerSecond: ok / elapsed,
      peaks,
      samples,
      observerMs,
      walBytes: end.bytes,
      growthBytes: peaks.bytes - initial,
      api: readProbe('api'),
      worker: readProbe('worker'),
    }),
  );
  assert.ok(!stop && !unexpected && !peaks.failed);
  for (const key of Object.keys(expected)) assert.ok(stats[key]?.ok, key);
  assert.equal(stats.invalid.validation, 1);
  assert.equal(stats.denied.denied, 1);
  assert.equal(
    await db.stockMovement.count({
      where: { reason: 'Unauthorized sentinel' },
    }),
    0,
  );
  assert.equal(
    (
      await db.stockItem.aggregate({
        where: { id: { in: teams.map((t) => t.stock) } },
        _sum: { quantity: true },
      })
    )._sum.quantity,
    500 * teams.length + stats.adjust.ok - stats.dispense.ok,
  );
  assert.equal(
    await db.payment.count({ where: { reference: { startsWith: 'PERF-' } } }),
    stats.payment.ok,
  );
  assert.ok(stats.flow.ok && stats.financial.ok);

  const rows = await db.auditLog.findMany({
    where: { correlationId: { in: [...audits.keys()] } },
    select: { correlationId: true, userId: true, action: true },
  });
  for (const row of rows) {
    const pair = audits.get(row.correlationId);
    if (pair && pair[0] === row.userId && pair[1] === row.action)
      audits.delete(row.correlationId);
  }
  assert.equal(audits.size, 0, 'Unmatched audit events');
  assert.equal(await db.stockItem.count({ where: { quantity: { lt: 0 } } }), 0);
  const [bad] = await db.$queryRaw`SELECT
 EXISTS(SELECT 1 FROM "Payment" GROUP BY reference HAVING count(*)>1) AS duplicate,
 EXISTS(SELECT 1 FROM "Admission" WHERE "dischargedAt" IS NULL GROUP BY "bedId" HAVING count(*)>1) AS doubled,
 EXISTS(SELECT 1 FROM "Admission" a JOIN "Visit" v ON a."visitId"=v.id WHERE a."dischargedAt" IS NULL AND v.status IN ('COMPLETED','DISCHARGED','CANCELLED')) AS stranded`;
  assert.ok(!Object.values(bad).some(Boolean));
  assert.equal(
    await db.payment.count({
      where: { reference: { in: receipts }, amountCents: 10000 },
    }),
    receipts.length,
  );
  assert.equal(
    await db.auditLog.count({
      where: { action: 'MPESA_PAYMENT_CONFIRMED', actorType: 'SYSTEM' },
    }),
    receipts.length,
  );
  const inbox = await (
    await fetch(env.CMS_TEST_INBOX_URL + '/api/v1/messages', {
      redirect: 'error',
    })
  ).json();
  assert.ok(inbox.total >= receipts.length, 'No Mailpit capture');
  assert.equal(
    await db.authEmailOutbox.count({
      where: { OR: [{ failed: true }, { finishedAt: null }] },
    }),
    0,
  );
  console.log(
    JSON.stringify({
      invariants: 'passed',
      matchedAudits: rows.length,
      mailpit: inbox.total,
      simulatedReceipts: receipts.length,
      workerRestart: env.CMS_BENCH_RESTART === 'true',
    }),
  );
}
main()
  .catch((error) => {
    console.error(
      'Mixed verification failed',
      error.code ?? error.name,
      error.stack
        ?.split('\n')
        .find((line) => line.includes('mixed.cjs:'))
        ?.trim(),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await queue.close();
    redis.disconnect();
    await db.$disconnect();
  });
