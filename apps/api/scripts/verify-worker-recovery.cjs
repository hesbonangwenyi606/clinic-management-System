const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { createServer: createSmtpFailure } = require('node:net');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.CMS_TEST_DATABASE, 'true');
const database = new URL(process.env.DATABASE_URL);
assert.equal(database.hostname, '127.0.0.1');
assert.match(database.pathname, /^\/cms_recovery_[a-f0-9]{12}_test$/);
const redis = new URL(process.env.CMS_REDIS_URL);
assert.equal(redis.hostname, '127.0.0.1');
assert.equal(
  process.env.CMS_REDIS_NAMESPACE,
  'recovery-' + database.pathname.slice(14, -5),
);

if (require.main === module) {
  run().catch((error) => {
    console.error(
      error instanceof assert.AssertionError
        ? error.message
        : 'Worker recovery drill failed.',
    );
    process.exitCode = 1;
  });
} else {
  const fixture = new URL(process.env.CMS_WORKER_RECOVERY_FIXTURE_URL);
  assert.equal(fixture.protocol, 'http:');
  assert.equal(fixture.hostname, '127.0.0.1');
  const originalFetch = global.fetch;
  global.fetch = (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input);
    assert.equal(target.origin, 'https://sandbox.safaricom.co.ke');
    return originalFetch(
      new URL(target.pathname + target.search, fixture),
      init,
    );
  };
}

async function run() {
  const { PrismaClient } = require('@prisma/client');
  const { Queue } = require('bullmq');
  const { jobNames, queueName } = require('../dist/jobs/job-queue');
  const {
    redisClient,
    redisConfiguration,
  } = require('../dist/redis/redis-config');
  const db = new PrismaClient();
  const connection = redisClient(redisConfiguration(), 'producer');
  const queue = new Queue(queueName, {
    connection,
    prefix: process.env.CMS_REDIS_NAMESPACE + ':jobs',
  });
  queue.on('error', () => undefined);
  let worker;
  let workerExit;
  let queries = 0;
  let unexpectedRequests = 0;
  let finishDrainQuery;
  let smtpFailures = 0;
  let workerLogs = '';
  const canary = randomUUID();
  const rejectedCheckoutId = 'synthetic-rejected-' + randomUUID();
  const smtp = createSmtpFailure((socket) => {
    smtpFailures++;
    socket.end('554 Synthetic SMTP rejection ' + canary + '\r\n');
  });
  const checkoutId = 'synthetic-worker-' + randomUUID();
  const drainCheckoutId = 'synthetic-worker-' + randomUUID();
  const receipt = 'SYN' + randomUUID().replaceAll('-', '').slice(0, 15);
  const drainReceipt = 'SYN' + randomUUID().replaceAll('-', '').slice(0, 15);
  const server = createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json');
    if (request.url.startsWith('/oauth/')) {
      response.end(
        JSON.stringify({ access_token: 'synthetic', expires_in: '3599' }),
      );
      return;
    }
    const body = [];
    for await (const chunk of request) body.push(chunk);
    const queried = JSON.parse(Buffer.concat(body)).CheckoutRequestID;
    if (
      request.url === '/mpesa/stkpushquery/v1/query' &&
      queried === rejectedCheckoutId
    ) {
      response.writeHead(503).end(JSON.stringify({ errorMessage: canary }));
      return;
    }
    if (
      request.url !== '/mpesa/stkpushquery/v1/query' ||
      ![checkoutId, drainCheckoutId].includes(queried)
    ) {
      unexpectedRequests++;
      response.writeHead(400).end('{}');
      return;
    }
    const sendSuccess = () =>
      response.end(
        JSON.stringify({
          ResponseCode: '0',
          ResultCode: '0',
          CheckoutRequestID: queried,
        }),
      );
    if (queried === drainCheckoutId) {
      finishDrainQuery = sendSuccess;
      return;
    }
    // Hold the first request open until the worker process is killed.
    if (++queries > 1) sendSuccess();
  });

  async function until(label, seconds, predicate) {
    const deadline = Date.now() + seconds * 1000;
    do {
      assert.ok(
        worker && worker.exitCode === null && worker.signalCode === null,
        'Synthetic worker exited early.',
      );
      const result = await predicate();
      if (result) return result;
      await delay(250);
    } while (Date.now() < deadline);
    assert.fail(label);
  }

  function startWorker() {
    worker = spawn(
      process.execPath,
      ['--require', __filename, 'dist/worker.js'],
      {
        cwd: resolve(__dirname, '..'),
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          NODE_OPTIONS: '',
          CMS_BACKGROUND_JOBS: 'true',
          CMS_WORKER_CONCURRENCY: '1',
          CMS_PAYMENT_SWEEP_MS: '5000',
          CMS_WORKER_RECOVERY_FIXTURE_URL:
            'http://127.0.0.1:' + server.address().port,
          MPESA_ENVIRONMENT: 'sandbox',
          MPESA_CONSULTATION_FEE_KES: '100',
          MPESA_CONSUMER_KEY: 'synthetic',
          MPESA_CONSUMER_SECRET: 'synthetic',
          MPESA_SHORTCODE: '174379',
          MPESA_PASSKEY: 'synthetic',
          MPESA_CALLBACK_URL:
            'https://fixture.example.test/api/v1/mpesa/callback',
        },
      },
    );
    for (const stream of [worker.stdout, worker.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (data) => {
        workerLogs += data;
      });
    }
    workerExit = once(worker, 'exit');
  }

  function prepareAttempt(actor, checkoutId, receipt, lastName) {
    return db.mpesaAttempt.create({
      data: {
        checkoutId,
        callbackReceipt: receipt,
        callbackResultCode: 0,
        amount: 100,
        phone: '254700000001',
        status: 'PENDING',
        pendingPatient: { firstName: 'Worker', lastName },
        createdById: actor.id,
        tokenHash: randomUUID(),
        updatedAt: new Date(Date.now() - 20_000),
      },
    });
  }

  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    smtp.listen(0, '127.0.0.1');
    await once(smtp, 'listening');
    Object.assign(process.env, {
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtp.address().port),
      SMTP_FROM: 'worker-fixture@example.test',
      APP_PUBLIC_URL: 'https://fixture.example.test',
      CMS_AUTH_EMAIL_OUTBOX_KEY: randomBytes(32).toString('hex'),
    });
    const [target] = await db.$queryRaw`SELECT current_database() AS name`;
    assert.equal(target.name, database.pathname.slice(1));
    assert.equal(
      await db.mpesaAttempt.count(),
      0,
      'Recovery database already contains payment attempts.',
    );
    assert.equal(
      await db.authEmailOutbox.count(),
      0,
      'Recovery database already contains outbox records.',
    );
    const actor = await db.user.create({
      data: {
        email: 'worker-fixture@example.test',
        firstName: 'Worker',
        lastName: 'Fixture',
        passwordHash: 'unused',
        role: 'RECEPTIONIST',
      },
    });
    const { id } = await prepareAttempt(
      actor,
      checkoutId,
      receipt,
      'RecoveryFixture',
    );
    const attempt = () => db.mpesaAttempt.findUniqueOrThrow({ where: { id } });
    startWorker();
    await until(
      'Worker did not reach the held provider query.',
      25,
      () => queries === 1,
    );
    const interrupted = (await queue.getActive()).find(
      (job) => job.name === jobNames.payments,
    );
    assert.ok(interrupted, 'No active reconciliation sweep to interrupt.');
    const held = await attempt();
    assert.equal(held.status, 'PENDING');
    assert.ok(held.reconciliationAfter > new Date());
    assert.equal(await db.payment.count({ where: { reference: receipt } }), 0);
    assert.ok(worker.kill('SIGKILL'));
    assert.deepEqual(await workerExit, [null, 'SIGKILL']);
    console.log(
      'PASS worker killed during a held synthetic payment status query',
    );

    startWorker();
    let recoveryState = 'unknown';
    let stalledCount = 0;
    try {
      // Allow a prior worker's Redis check lease to expire, then allow
      // multiple 30-second scans for marking and recovering the active job.
      await until(
        'Interrupted BullMQ sweep did not recover as a stalled job.',
        125,
        async () => {
          const job = await queue.getJob(interrupted.id);
          recoveryState = job ? await job.getState() : 'missing';
          stalledCount = job?.stalledCounter ?? 0;
          return stalledCount === 1 && recoveryState === 'completed';
        },
      );
    } catch (error) {
      console.error(
        `Synthetic sweep state ${recoveryState}, stall count ${stalledCount}.`,
      );
      throw error;
    }
    const settled = await until(
      'Expired payment lease was not rediscovered.',
      35,
      async () => {
        const result = await attempt();
        return result.status === 'CONFIRMED' && result;
      },
    );
    console.log(
      'PASS BullMQ recovered the stalled sweep and rediscovered the expired PostgreSQL payment lease',
    );

    const replay = await queue.add(jobNames.payments, {});
    await until(
      'Follow-up reconciliation sweep did not complete.',
      15,
      async () => (await replay.getState()) === 'completed',
    );
    assert.equal(queries, 2);
    assert.equal(unexpectedRequests, 0);
    assert.equal(
      await db.patient.count({ where: { lastName: 'RecoveryFixture' } }),
      1,
    );
    const payments = await db.payment.findMany({
      where: { invoiceId: settled.invoiceId },
    });
    assert.equal(payments.length, 1);
    assert.equal(payments[0].reference, receipt);
    assert.equal(payments[0].amountCents, 10_000);
    assert.equal(
      await db.auditLog.count({
        where: {
          action: 'MPESA_PAYMENT_CONFIRMED',
          entityId: settled.invoiceId,
          actorType: 'SYSTEM',
        },
      }),
      1,
    );
    console.log(
      'PASS follow-up sweep produced no duplicate query, payment, audit event or patient registration',
    );

    const failing = await queue.add(
      'synthetic-retry-exhaustion',
      {},
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
      },
    );
    await until(
      'BullMQ did not exhaust the synthetic job retries.',
      20,
      async () => (await failing.getState()) === 'failed',
    );
    const failed = await queue.getJob(failing.id);
    assert.equal(failed.attemptsMade, 3);
    assert.ok(failed.finishedOn - failed.timestamp >= 6000);
    assert.equal(failed.failedReason, 'Scheduled work failed.');
    console.log(
      'PASS synthetic scheduled job exhausted three attempts with backoff and retained a sanitized failure',
    );

    const draining = await prepareAttempt(
      actor,
      drainCheckoutId,
      drainReceipt,
      'DrainFixture',
    );
    await until(
      'Worker did not reach the graceful drain query.',
      20,
      () => finishDrainQuery,
    );
    assert.ok(worker.kill('SIGTERM'));
    await delay(500);
    assert.equal(
      worker.signalCode,
      null,
      'Worker exited before its active query could finish.',
    );
    finishDrainQuery();
    assert.deepEqual(
      await Promise.race([
        workerExit,
        delay(15_000, 'shutdown deadline exceeded', { ref: false }),
      ]),
      [null, 'SIGTERM'],
    );
    const drained = await db.mpesaAttempt.findUniqueOrThrow({
      where: { id: draining.id },
    });
    assert.equal(drained.status, 'CONFIRMED');
    assert.equal(
      await db.payment.count({
        where: { invoiceId: drained.invoiceId, reference: drainReceipt },
      }),
      1,
    );
    assert.equal(unexpectedRequests, 0);
    console.log(
      'PASS SIGTERM drained the active reconciliation sweep and committed its payment before worker exit',
    );

    const {
      AccountEmailService,
    } = require('../dist/auth/account-email.service');
    const { readEmailWork } = require('../dist/auth/account-email-outbox');
    const email = new AccountEmailService(db);
    const recipient = await db.user.create({
      data: {
        email: canary + '@example.test',
        invitationPending: true,
        firstName: 'Synthetic',
        lastName: 'Confidential',
        passwordHash: 'unused',
        role: 'RECEPTIONIST',
      },
    });
    assert.equal(
      await db.$transaction((tx) =>
        email.queueLink(tx, recipient, 'INVITATION'),
      ),
      true,
    );
    const emailWork = await db.authEmailOutbox.findFirstOrThrow({
      where: { userId: recipient.id },
    });
    const { token } = readEmailWork(emailWork.id, emailWork.sealed);
    const rejected = await prepareAttempt(
      actor,
      rejectedCheckoutId,
      'SYN' + randomUUID().replaceAll('-', '').slice(0, 15),
      'RejectedFixture',
    );
    startWorker();
    await until(
      'Synthetic SMTP and Daraja failures were not observed.',
      25,
      async () => {
        const work = await db.authEmailOutbox.findUniqueOrThrow({
          where: { id: emailWork.id },
        });
        return (
          smtpFailures > 0 &&
          work.attempts > 0 &&
          !work.claimId &&
          workerLogs.includes('Account email could not be delivered.') &&
          workerLogs.includes('MPESA_RECONCILIATION_FAILED')
        );
      },
    );
    const unposted = await db.mpesaAttempt.findUniqueOrThrow({
      where: { id: rejected.id },
    });
    assert.equal(unposted.status, 'PENDING');
    assert.equal(unposted.invoiceId, null);
    assert.ok(
      !workerLogs.includes(canary),
      'Worker log contained a confidential fixture value.',
    );
    assert.ok(
      !workerLogs.includes(token),
      'Worker log contained an email token.',
    );
    assert.ok(
      !workerLogs.includes(rejectedCheckoutId),
      'Worker log contained a provider reference.',
    );
    console.log(
      'PASS SMTP and Daraja failure logs excluded confidential input and email token',
    );
  } finally {
    if (worker && worker.exitCode === null && worker.signalCode === null) {
      worker.kill('SIGTERM');
      const forced = setTimeout(() => worker.kill('SIGKILL'), 10_000);
      try {
        await workerExit;
      } finally {
        clearTimeout(forced);
      }
    }
    if (smtp.listening) await new Promise((done) => smtp.close(done));
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    await queue.close();
    connection.disconnect();
    await db.$disconnect();
  }
}
