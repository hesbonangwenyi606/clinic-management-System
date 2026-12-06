const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { test } = require('node:test');
const { PrismaClient } = require('@prisma/client');
const { MpesaService } = require('../dist/mpesa/mpesa.module');

test(
  'background M-Pesa recovery leaves disputed attempts untouched and posts one receipt',
  { timeout: 15000 },
  async (t) => {
    assert.equal(process.env.CMS_TEST_DATABASE, 'true');
    const target = new URL(process.env.DATABASE_URL);
    assert.match(target.pathname, /_test$/);
    assert.ok(['127.0.0.1', 'localhost', 'db'].includes(target.hostname));
    const first = new PrismaClient();
    const second = new PrismaClient();
    const left = new MpesaService(first);
    const right = new MpesaService(second);
    const queries = [];
    let slowCheckout;
    const server = createServer(async (request, response) => {
      response.setHeader('Content-Type', 'application/json');
      if (request.url.startsWith('/oauth/')) {
        response.end(JSON.stringify({ access_token: 'synthetic-token' }));
        return;
      }
      assert.equal(request.url, '/mpesa/stkpushquery/v1/query');
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const checkout = JSON.parse(Buffer.concat(chunks)).CheckoutRequestID;
      queries.push(checkout);
      if (checkout === slowCheckout) return;
      response.end(
        JSON.stringify({
          ResponseCode: '0',
          ResultCode: '0',
          CheckoutRequestID: checkout,
        }),
      );
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');

    const config = {
      CMS_BACKGROUND_JOBS: 'true',
      NODE_ENV: 'test',
      MPESA_ENVIRONMENT: 'sandbox',
      MPESA_CONSUMER_KEY: 'synthetic',
      MPESA_CONSUMER_SECRET: 'synthetic',
      MPESA_SHORTCODE: '174379',
      MPESA_PASSKEY: 'synthetic',
      MPESA_CALLBACK_URL: 'https://clinic.example.test/api/v1/mpesa/callback',
    };
    const saved = Object.fromEntries(
      Object.keys(config).map((key) => [key, process.env[key]]),
    );
    Object.assign(process.env, config);
    const fetch = global.fetch;
    global.fetch = (url, options) => {
      const remote = new URL(url);
      assert.equal(remote.origin, 'https://sandbox.safaricom.co.ke');
      const pace = () =>
        remote.pathname.includes('stkpushquery') &&
        JSON.parse(options.body).CheckoutRequestID === slowCheckout;
      return fetch(
        `http://127.0.0.1:${server.address().port}${remote.pathname}${remote.search}`,
        pace()
          ? {
              ...options,
              signal: AbortSignal.any([
                options.signal,
                AbortSignal.timeout(500),
              ]),
            }
          : options,
      );
    };
    let actor;
    let existingPatient;
    t.after(async () => {
      global.fetch = fetch;
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      server.closeAllConnections();
      server.close();
      try {
        if (actor) {
          const attempts = await first.mpesaAttempt.findMany({
            where: { createdById: actor.id },
            include: { invoice: { include: { visit: true } } },
          });
          await first.mpesaAttempt.deleteMany({
            where: { createdById: actor.id },
          });
          for (const { invoice } of attempts) {
            if (!invoice) continue;
            await first.payment.deleteMany({
              where: { invoiceId: invoice.id },
            });
            await first.invoice.delete({ where: { id: invoice.id } });
            await first.workflowEvent.deleteMany({
              where: { visitId: invoice.visitId },
            });
            await first.visit.delete({ where: { id: invoice.visitId } });
            await first.patient.delete({
              where: { id: invoice.visit.patientId },
            });
          }
          await first.auditLog.deleteMany({
            where: {
              OR: [
                { userId: actor.id },
                {
                  entityId: {
                    in: attempts.flatMap(({ id, invoice }) =>
                      invoice ? [id, invoice.id, invoice.visitId] : [id],
                    ),
                  },
                },
                ...attempts
                  .filter(({ invoice }) => invoice)
                  .map(({ invoice: { visit } }) => ({
                    patientId: visit.patientId,
                  })),
              ],
            },
          });
          await first.user.delete({ where: { id: actor.id } });
        }
        if (existingPatient)
          await first.patient.delete({ where: { id: existingPatient.id } });
      } finally {
        await Promise.all([first.$disconnect(), second.$disconnect()]);
      }
    });

    actor = await first.user.create({
      data: {
        email: `mpesa-worker-${randomUUID()}@example.test`,
        firstName: 'Synthetic',
        lastName: 'Worker',
        role: 'RECEPTIONIST',
        passwordHash: 'unused',
      },
    });
    const patient = { firstName: 'Synthetic', lastName: 'Backgroundpayment' };
    const eligibleAt = new Date(Date.now() - 30000);
    const createAttempt = (overrides = {}) =>
      first.mpesaAttempt.create({
        data: {
          createdById: actor.id,
          phone: '254712345678',
          amount: 100,
          tokenHash: randomBytes(32).toString('hex'),
          checkoutId: `synthetic-${randomUUID()}`,
          callbackReceipt: randomBytes(8).toString('hex').toUpperCase(),
          pendingPatient: patient,
          status: 'PENDING',
          createdAt: eligibleAt,
          updatedAt: eligibleAt,
          ...overrides,
        },
      });

    const stale = new Date(Date.now() - 48 * 60 * 60 * 1000);
    // The checkout is old, but the correlated callback receipt arrived recently.
    const eligible = await createAttempt({ createdAt: stale });
    slowCheckout = eligible.checkoutId;
    await Promise.all([
      createAttempt({ checkoutId: null }),
      createAttempt({
        reconciliationIssue: 'Synthetic mismatch held for review.',
      }),
      createAttempt({ status: 'AWAITING_RECEIPT', callbackReceipt: null }),
      createAttempt({ createdAt: stale, updatedAt: stale }),
    ]);

    assert.deepEqual(await left.status(eligible.id), {
      status: 'PENDING',
      message: null,
    });
    assert.deepEqual(queries, []);

    const firstSweep = await Promise.all([
      left.reconcilePending(),
      right.reconcilePending(),
    ]);
    assert.equal(
      firstSweep.reduce((total, sweep) => total + sweep.claimed, 0),
      1,
    );
    assert.deepEqual(queries, [eligible.checkoutId]);
    const waiting = await first.mpesaAttempt.findUniqueOrThrow({
      where: { id: eligible.id },
    });
    assert.equal(waiting.status, 'PENDING');
    assert.ok(waiting.reconciliationAfter > new Date());
    assert.equal((await right.reconcilePending()).claimed, 0);

    slowCheckout = undefined;
    await first.mpesaAttempt.update({
      where: { id: eligible.id },
      data: { reconciliationAfter: eligibleAt, updatedAt: eligibleAt },
    });
    const restarted = new MpesaService(second);
    const recovered = await Promise.all([
      left.reconcilePending(),
      restarted.reconcilePending(),
    ]);
    assert.equal(
      recovered.reduce((total, sweep) => total + sweep.claimed, 0),
      1,
    );
    assert.deepEqual(queries, [eligible.checkoutId, eligible.checkoutId]);
    assert.equal((await left.status(eligible.id)).status, 'CONFIRMED');
    const [payment] = await first.payment.findMany({
      where: { reference: eligible.callbackReceipt },
      include: { invoice: { include: { visit: true } } },
    });
    assert.ok(payment);
    assert.equal(payment.amountCents, 10000);
    assert.equal(payment.recordedBy, actor.id);
    assert.equal(payment.invoice.visit.createdById, actor.id);
    const audits = await first.auditLog.findMany({
      where: { entityId: payment.invoiceId, action: 'MPESA_PAYMENT_CONFIRMED' },
    });
    assert.equal(audits.length, 1);
    assert.equal(audits[0].actorType, 'SYSTEM');
    assert.equal(audits[0].userId, null);
    assert.match(audits[0].correlationId, /^[0-9a-f-]{36}$/);
    const providerAudit = await first.auditLog.findFirstOrThrow({
      where: { action: 'MPESA_CHECKOUT_VERIFIED', entityId: eligible.id },
    });
    assert.equal(providerAudit.actorType, 'PROVIDER');
    assert.equal(providerAudit.correlationId, audits[0].correlationId);
    assert.equal((await restarted.reconcilePending()).claimed, 0);
    assert.equal(
      await first.payment.count({
        where: { reference: eligible.callbackReceipt },
      }),
      1,
    );

    const verified = await createAttempt({
      status: 'VERIFIED_PENDING_POSTING',
      providerVerifiedAt: eligibleAt,
      reconciliationAfter: eligibleAt,
    });
    assert.equal(
      (await left.status(verified.id)).status,
      'VERIFIED_PENDING_POSTING',
    );
    const queryCount = queries.length;
    const postingSweeps = await Promise.all([
      left.reconcilePending(),
      restarted.reconcilePending(),
    ]);
    assert.equal(
      postingSweeps.reduce((total, sweep) => total + sweep.claimed, 0),
      1,
    );
    assert.equal(queries.length, queryCount);
    assert.equal((await left.status(verified.id)).status, 'CONFIRMED');
    assert.equal(
      await first.payment.count({
        where: { reference: verified.callbackReceipt },
      }),
      1,
    );

    const nationalId = String(Math.floor(10000000 + Math.random() * 89000000));
    existingPatient = await first.patient.create({
      data: { ...patient, idNumber: nationalId },
    });
    const blocked = await createAttempt({
      status: 'VERIFIED_PENDING_POSTING',
      pendingPatient: { ...patient, idNumber: nationalId },
      providerVerifiedAt: eligibleAt,
    });
    assert.equal((await left.reconcilePending()).claimed, 1);
    const held = await first.mpesaAttempt.findUniqueOrThrow({
      where: { id: blocked.id },
    });
    assert.equal(held.status, 'VERIFIED_PENDING_POSTING');
    assert.match(held.message, /Registration requires reconciliation/);
    assert.equal(held.invoiceId, null);
    await first.mpesaAttempt.update({
      where: { id: blocked.id },
      data: { reconciliationAfter: eligibleAt, updatedAt: eligibleAt },
    });
    assert.equal((await right.reconcilePending()).claimed, 0);
    assert.equal(
      await first.patient.count({ where: { idNumber: nationalId } }),
      1,
    );
    assert.equal(
      await first.payment.count({
        where: { reference: blocked.callbackReceipt },
      }),
      0,
    );
  },
);
