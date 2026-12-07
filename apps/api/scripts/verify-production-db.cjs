'use strict';

const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { PrismaClient } = require('@prisma/client');
const {
  migrationTarget,
  verifyMigrationIdentity,
} = require('./migrate-production.cjs');
const { PrismaService } = require('../dist/prisma/prisma.service.js');
const {
  AuditedTransaction,
} = require('../dist/prisma/audited-transaction.service.js');
const { PatientsService } = require('../dist/patients/patients.service.js');
const {
  BillingOperationsService,
} = require('../dist/billing/billing-operations.service.js');
const {
  AccountEmailService,
} = require('../dist/auth/account-email.service.js');
const { MpesaService } = require('../dist/mpesa/mpesa.module.js');

function runtimeUrl(file, role, owner) {
  const url = new URL(readFileSync(file, 'utf8').trim());
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.host, owner.host);
  assert.equal(url.pathname, owner.pathname);
  assert.equal(url.username, role);
  return url.toString();
}

async function main() {
  assert.equal(process.env.CMS_TEST_DATABASE, 'true');
  const { url, database } = migrationTarget();
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.ok(database.endsWith('_test'));
  const apiUrl = runtimeUrl(
    process.env.CMS_TEST_API_DATABASE_URL_FILE,
    'cms_api',
    url,
  );
  const workerUrl = runtimeUrl(
    process.env.CMS_TEST_WORKER_DATABASE_URL_FILE,
    'cms_worker',
    url,
  );
  await verifyMigrationIdentity(url, database);

  const owner = new PrismaClient({ datasourceUrl: url.toString() });
  process.env.NODE_ENV = 'production';
  process.env.CMS_PROCESS_KIND = 'api';
  process.env.DATABASE_URL = apiUrl;
  const api = new PrismaService();
  process.env.CMS_PROCESS_KIND = 'worker';
  process.env.DATABASE_URL = workerUrl;
  const worker = new PrismaService();

  try {
    process.env.CMS_PROCESS_KIND = 'api';
    await api.onModuleInit();
    process.env.CMS_PROCESS_KIND = 'worker';
    await worker.onModuleInit();
    await assert.rejects(api.onModuleInit(), /database runtime role/i);
    console.log(
      'Both restricted production database startup guards passed and mismatched role was rejected.',
    );

    // No external integrations are permitted. A preverified fixture only
    // exercises the durable posting path, so any fetch is a test failure.
    global.fetch = async () => {
      throw new Error(
        'Outbound requests are unavailable in this verification.',
      );
    };
    process.env.NODE_ENV = 'test';
    process.env.CMS_BACKGROUND_JOBS = 'true';
    process.env.CMS_AUTH_EMAIL_OUTBOX_KEY = randomBytes(32).toString('hex');
    process.env.SMTP_LOCAL_CAPTURE = 'true';
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = '1';
    process.env.SMTP_USER = '';
    process.env.SMTP_PASSWORD = '';
    process.env.SMTP_FROM = 'verify@example.test';
    process.env.APP_PUBLIC_URL = 'http://localhost:3000';
    process.env.MPESA_ENVIRONMENT = 'sandbox';

    const account = await owner.user.create({
      data: {
        email: 'restricted-' + randomUUID() + '@example.test',
        firstName: 'Synthetic',
        lastName: 'Operator',
        role: 'SUPER_ADMIN',
        passwordHash: 'fixture-unused',
      },
    });
    const actor = { sub: account.id, role: account.role };
    const patients = new PatientsService(api);
    const billing = new BillingOperationsService(
      api,
      new AuditedTransaction(api),
    );

    const patient = await patients.create(
      { firstName: 'Synthetic', lastName: 'Restricted' },
      account.id,
    );
    const result = await patients.get(patient.id, account.id);
    assert.equal(result.id, patient.id);
    assert.equal(
      await owner.auditLog.count({
        where: { entityId: patient.id, action: 'PATIENT_VIEWED' },
      }),
      1,
    );
    const visit = await api.visit.create({
      data: {
        patientId: patient.id,
        createdById: account.id,
        reason: 'Synthetic',
        type: 'OUTPATIENT',
      },
    });
    const invoice = await billing.invoice(
      { visitId: visit.id, amountCents: 1000, description: 'Synthetic' },
      actor,
    );
    const reference = randomUUID();
    let denied = false;
    try {
      await owner.$executeRaw`REVOKE INSERT ON "AuditLog" FROM cms_api`;
      denied = true;
      await assert.rejects(
        patients.get(patient.id, account.id),
        /denied access|permission denied/i,
      );
      const patientCount = await owner.patient.count();
      await assert.rejects(
        patients.create(
          { firstName: 'Synthetic', lastName: 'Rolled back' },
          account.id,
        ),
        /denied access|permission denied/i,
      );
      assert.equal(await owner.patient.count(), patientCount);
      await assert.rejects(
        billing.payment(
          invoice.id,
          { amountCents: 400, method: 'CASH', reference },
          actor,
        ),
        /denied access|permission denied/i,
      );
      assert.equal(await owner.payment.count({ where: { reference } }), 0);
    } finally {
      if (denied)
        await owner.$executeRaw`GRANT INSERT ON "AuditLog" TO cms_api`;
    }
    const payment = await billing.payment(
      invoice.id,
      { amountCents: 400, method: 'CASH', reference },
      actor,
    );
    assert.equal(payment.amountCents, 400);
    console.log(
      'Restricted API emitted audit before returning patient data and rolled back patient/payment writes when audit INSERT was unavailable.',
    );

    await new AccountEmailService(api).queue(account.email, 'VERIFY');
    await new AccountEmailService(worker).processPending(1);
    assert.equal(
      await owner.authEmailToken.count({
        where: { userId: account.id, purpose: 'VERIFY' },
      }),
      1,
    );
    assert.equal(
      await owner.authEmailOutbox.count({
        where: { userId: account.id, kind: 'LINK' },
      }),
      1,
    );

    const receipt = 'SYNTH-' + randomUUID();
    const attempt = await owner.mpesaAttempt.create({
      data: {
        createdById: account.id,
        checkoutId: 'synthetic-' + randomUUID(),
        tokenHash: randomUUID(),
        amount: 10,
        phone: '254700000000',
        status: 'VERIFIED_PENDING_POSTING',
        callbackReceipt: receipt,
        pendingPatient: { firstName: 'Synthetic', lastName: 'Worker' },
        updatedAt: new Date(Date.now() - 60000),
      },
    });
    const reconciliation = new MpesaService(worker);
    assert.equal((await reconciliation.reconcilePending()).claimed, 1);
    assert.equal(
      (
        await owner.mpesaAttempt.findUniqueOrThrow({
          where: { id: attempt.id },
        })
      ).status,
      'CONFIRMED',
    );
    assert.equal(
      await owner.payment.count({ where: { reference: receipt } }),
      1,
    );
    assert.equal((await reconciliation.reconcilePending()).claimed, 0);
    console.log(
      'Restricted worker issued durable email work and posted one preverified synthetic M-Pesa receipt without provider contact.',
    );
  } finally {
    await Promise.all([
      api.onApplicationShutdown(),
      worker.onApplicationShutdown(),
      owner.$disconnect(),
    ]);
  }
}

main().catch((error) => {
  const code =
    typeof error.code === 'string' ? error.code : 'verification failure';
  console.error('Restricted database workflow failed (' + code + ').');
  process.exitCode = 1;
});
