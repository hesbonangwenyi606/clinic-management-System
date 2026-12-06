const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { PrismaClient } = require('@prisma/client');
const { MpesaService } = require('../dist/mpesa/mpesa.module');
const {
  PatientPortalService,
} = require('../dist/portal/patient-portal.service');
const { WorkflowsService } = require('../dist/workflows/workflows.service');
const { operationsFixture } = require('./operations-fixture.cjs');

function testDatabase() {
  assert.equal(process.env.CMS_TEST_DATABASE, 'true');
  assert.match(new URL(process.env.DATABASE_URL).pathname, /_test$/);
  return new PrismaClient();
}

test(
  'independent payment connections preserve allocation and replay',
  { timeout: 15000 },
  async () => {
    const first = testDatabase();
    const second = testDatabase();
    const ids = {};
    try {
      const user = await first.user.create({
        data: {
          email: `financial-${randomUUID()}@example.test`,
          firstName: 'Financial',
          lastName: 'Fixture',
          passwordHash: 'unused',
          role: 'SUPER_ADMIN',
        },
      });
      ids.user = user.id;
      const actor = { sub: user.id, role: user.role };
      const patient = await first.patient.create({
        data: { firstName: 'Payment', lastName: 'Fixture' },
      });
      ids.patient = patient.id;
      const visit = await first.visit.create({
        data: {
          patientId: patient.id,
          createdById: user.id,
          type: 'OUTPATIENT',
          reason: 'Fixture',
        },
      });
      ids.visit = visit.id;
      const left = operationsFixture(first);
      const right = operationsFixture(second);
      const invoice = await left.invoice(
        { visitId: visit.id, description: 'Fixture', amountCents: 12000 },
        actor,
      );
      ids.invoice = invoice.id;
      const input = {
        amountCents: 6000,
        method: 'CASH',
        reference: randomUUID(),
      };
      const [saved, replay] = await Promise.all([
        left.payment(invoice.id, input, actor),
        right.payment(invoice.id, input, actor),
      ]);
      assert.equal(saved.id, replay.id);
      assert.equal(
        await first.auditLog.count({
          where: { entityId: saved.id, action: 'PAYMENT_RECORDED' },
        }),
        1,
      );
      await assert.rejects(
        right.payment(invoice.id, { ...input, amountCents: 5000 }, actor),
        { status: 409 },
      );
      const unrelated = () => ({ ...input, reference: randomUUID() });
      const contenders = await Promise.allSettled([
        left.payment(invoice.id, unrelated(), actor),
        right.payment(invoice.id, unrelated(), actor),
      ]);
      assert.equal(
        contenders.filter((result) => result.status === 'fulfilled').length,
        1,
      );
      const rejection = contenders.find(
        (result) => result.status === 'rejected',
      );
      assert.equal(rejection.reason.status, 409);
      const stored = await first.payment.findMany({
        where: { invoiceId: invoice.id },
      });
      assert.equal(stored.length, 2);
      assert.equal(
        stored.reduce((total, payment) => total + payment.amountCents, 0),
        12000,
      );
      const reversals = await Promise.allSettled([
        new WorkflowsService(first, left.audit).reverse(
          saved.id,
          'Synthetic correction',
          actor,
        ),
        new WorkflowsService(second, right.audit).reverse(
          saved.id,
          'Synthetic correction',
          actor,
        ),
      ]);
      assert.equal(
        reversals.filter((result) => result.status === 'fulfilled').length,
        1,
      );
      assert.equal(
        await first.paymentReversal.count({ where: { paymentId: saved.id } }),
        1,
      );
      assert.equal(
        await first.payment.count({ where: { invoiceId: invoice.id } }),
        2,
      );
      const legacyReference = 'MixedCase' + randomUUID();
      const legacy = await first.payment.create({
        data: {
          invoiceId: invoice.id,
          recordedBy: user.id,
          amountCents: 6000,
          method: 'MPESA_RECORDED',
          reference: legacyReference,
        },
      });
      const historicalReplay = await right.payment(
        invoice.id,
        {
          method: 'MPESA_RECORDED',
          amountCents: 6000,
          reference: legacyReference.toUpperCase(),
        },
        actor,
      );
      assert.equal(historicalReplay.id, legacy.id);
      assert.equal(historicalReplay.reference, legacyReference);
    } finally {
      if (ids.invoice) {
        await first.paymentReversal.deleteMany({
          where: { payment: { invoiceId: ids.invoice } },
        });
        await first.payment.deleteMany({ where: { invoiceId: ids.invoice } });
        await first.invoice.delete({ where: { id: ids.invoice } });
      }
      if (ids.visit) await first.visit.delete({ where: { id: ids.visit } });
      if (ids.patient)
        await first.patient.delete({ where: { id: ids.patient } });
      if (ids.user) {
        await first.auditLog.deleteMany({ where: { userId: ids.user } });
        await first.user.delete({ where: { id: ids.user } });
      }
      await Promise.all([first.$disconnect(), second.$disconnect()]);
    }
  },
);

test(
  'Daraja HTTP fixture retains late evidence and recovers a rolled-back consultation exactly once',
  { timeout: 15000 },
  async (t) => {
    const db = testDatabase();
    const second = testDatabase();
    const checkoutId = 'synthetic-' + randomUUID();
    const receipt = randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase();
    const nationalId = String(
      Math.floor(10_000_000 + Math.random() * 89_000_000),
    );
    const ids = {};
    const prompts = [];
    const queries = [];
    const outcomes = new Map();
    const server = createServer(async (request, response) => {
      response.setHeader('Content-Type', 'application/json');
      if (request.url.startsWith('/oauth/')) {
        response.end(
          JSON.stringify({
            access_token: 'fixture-oauth-token',
            expires_in: '3599',
          }),
        );
        return;
      }
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const payload = JSON.parse(Buffer.concat(chunks).toString());
      if (request.url.includes('/processrequest')) {
        prompts.push(payload);
        response.statusCode = 504;
        response.end('{}');
        return;
      }
      queries.push(payload.CheckoutRequestID);
      response.end(
        JSON.stringify({
          ResponseCode: '0',
          ResultCode: outcomes.get(payload.CheckoutRequestID) ?? '0',
          CheckoutRequestID: payload.CheckoutRequestID,
        }),
      );
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const originalFetch = global.fetch;
    const config = {
      CMS_BACKGROUND_JOBS: 'false',
      MPESA_ENVIRONMENT: 'sandbox',
      MPESA_CONSULTATION_FEE_KES: '100',
      MPESA_CONSUMER_KEY: 'fixture-key',
      MPESA_CONSUMER_SECRET: 'fixture-secret',
      MPESA_SHORTCODE: '174379',
      MPESA_PASSKEY: 'fixture-passkey',
      MPESA_CALLBACK_URL: 'https://clinic.example.test/api/v1/mpesa/callback',
    };
    const previous = Object.fromEntries(
      Object.keys(config).map((key) => [key, process.env[key]]),
    );
    Object.assign(process.env, config);
    global.fetch = (url, options) => {
      const destination = new URL(url);
      assert.equal(destination.origin, 'https://sandbox.safaricom.co.ke');
      return originalFetch(
        `http://127.0.0.1:${server.address().port}${destination.pathname}${destination.search}`,
        options,
      );
    };
    t.after(async () => {
      global.fetch = originalFetch;
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      server.closeAllConnections();
      server.close();
      if (ids.portalAccounts) {
        await db.auditLog.deleteMany({
          where: { userId: { in: ids.portalAccounts } },
        });
        await db.user.deleteMany({ where: { id: { in: ids.portalAccounts } } });
      }
      if (ids.user) {
        const attempts = await db.mpesaAttempt.findMany({
          where: { createdById: ids.user },
          include: { invoice: { include: { visit: true } } },
        });
        if (ids.reviewer) {
          await db.mpesaAttempt.updateMany({
            where: { createdById: ids.user },
            data: { reviewedEvidenceId: null },
          });
          const reviewers = [ids.reviewer, ids.secondReviewer].filter(Boolean);
          await db.mpesaReview.deleteMany({
            where: { actorId: { in: reviewers } },
          });
          await db.auditLog.deleteMany({
            where: { userId: { in: reviewers } },
          });
          await db.user.deleteMany({ where: { id: { in: reviewers } } });
        }
        await db.mpesaAttempt.deleteMany({ where: { createdById: ids.user } });
        for (const { invoice } of attempts) {
          if (!invoice) continue;
          await db.payment.deleteMany({ where: { invoiceId: invoice.id } });
          await db.invoice.delete({ where: { id: invoice.id } });
          await db.workflowEvent.deleteMany({
            where: { visitId: invoice.visitId },
          });
          await db.visit.delete({ where: { id: invoice.visitId } });
          await db.patient.delete({ where: { id: invoice.visit.patientId } });
          if (ids.permanent === invoice.visit.patientId)
            ids.permanent = undefined;
        }
        await db.auditLog.deleteMany({ where: { userId: ids.user } });
        await db.user.delete({ where: { id: ids.user } });
      }
      if (ids.permanent)
        await db.patient.delete({ where: { id: ids.permanent } });
      if (ids.alternative)
        await db.patient.deleteMany({ where: { id: ids.alternative } });
      if (ids.archived)
        await db.patient.delete({ where: { id: ids.archived } });
      if (ids.conflict)
        await db.patient.delete({ where: { id: ids.conflict } });
      await Promise.all([db.$disconnect(), second.$disconnect()]);
    });
    const actor = await db.user.create({
      data: {
        email: `provider-${randomUUID()}@example.test`,
        firstName: 'Provider',
        lastName: 'Fixture',
        passwordHash: 'unused',
        role: 'RECEPTIONIST',
      },
    });
    ids.user = actor.id;
    const user = { sub: actor.id, role: actor.role };
    const data = {
      patient: {
        firstName: 'Provider',
        lastName: 'Journey',
        idNumber: nationalId,
      },
      phone: '+254712345678',
      amount: 100,
      operationId: randomUUID(),
    };
    const service = new MpesaService(db);
    const other = new MpesaService(second);
    const [attempt, replay] = await Promise.all([
      service.start(data, user),
      other.start(data, user),
    ]);
    assert.equal(attempt.id, replay.id);
    assert.equal(
      (await db.mpesaAttempt.findUniqueOrThrow({ where: { id: attempt.id } }))
        .status,
      'UNKNOWN',
    );
    await assert.rejects(service.start({ ...data, amount: 101 }, user), {
      status: 409,
    });
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].Amount, 100);
    assert.equal(prompts[0].PhoneNumber, '254712345678');
    const token = prompts[0].CallBackURL.split('/').at(-1);
    const callback = {
      Body: {
        stkCallback: {
          CheckoutRequestID: checkoutId,
          ResultCode: 0,
          CallbackMetadata: {
            Item: [
              { Name: 'MpesaReceiptNumber', Value: receipt },
              { Name: 'PhoneNumber', Value: 254712345678 },
              { Name: 'Amount', Value: 100 },
            ],
          },
        },
      },
    };
    const conflict = await db.patient.create({
      data: { firstName: 'Other', lastName: 'Fixture', idNumber: nationalId },
    });
    ids.conflict = conflict.id;
    await assert.rejects(service.callback(token, callback), { status: 503 });
    const unresolved = await db.mpesaAttempt.findUniqueOrThrow({
      where: { id: attempt.id },
    });
    assert.equal(unresolved.status, 'VERIFIED_PENDING_POSTING');
    assert.equal(unresolved.callbackReceipt, receipt);
    assert.equal(unresolved.invoiceId, null);
    assert.equal(await db.payment.count({ where: { reference: receipt } }), 0);
    await db.patient.delete({ where: { id: conflict.id } });
    ids.conflict = undefined;
    await db.mpesaAttempt.update({
      where: { id: attempt.id },
      data: { updatedAt: new Date(0) },
    });
    const evidenceAudit = await db.auditLog.findFirstOrThrow({
      where: {
        action: 'MPESA_CALLBACK_EVIDENCE_RECORDED',
        entityId: attempt.id,
      },
    });
    assert.equal(evidenceAudit.actorType, 'PROVIDER');
    assert.equal(evidenceAudit.userId, null);
    assert.equal(evidenceAudit.outcome, 'SUCCESS');
    assert.equal(JSON.stringify(evidenceAudit).includes(receipt), false);
    const verification = await db.auditLog.findFirstOrThrow({
      where: { action: 'MPESA_CHECKOUT_VERIFIED', entityId: attempt.id },
    });
    assert.equal(verification.actorType, 'PROVIDER');
    assert.equal(verification.userId, null);
    const status = await other.status(attempt.id);
    assert.equal(status.status, 'CONFIRMED');
    const settledAttempt = await db.mpesaAttempt.findUniqueOrThrow({
      where: { id: attempt.id },
    });
    const posting = await db.auditLog.findFirstOrThrow({
      where: {
        entityId: settledAttempt.invoiceId,
        action: 'MPESA_PAYMENT_CONFIRMED',
      },
    });
    assert.equal(posting.actorType, 'SYSTEM');
    assert.equal(posting.userId, null);
    await service.callback(token, callback);
    assert.equal(
      await db.auditLog.count({
        where: {
          action: 'MPESA_CALLBACK_EVIDENCE_RECORDED',
          entityId: attempt.id,
        },
      }),
      1,
    );
    const posted = await db.mpesaAttempt.findUniqueOrThrow({
      where: { id: attempt.id },
      include: {
        invoice: {
          include: { payments: true, visit: { include: { patient: true } } },
        },
      },
    });
    assert.equal(posted.pendingPatient, null);
    assert.equal(posted.invoice.visit.patient.idNumber, nationalId);
    assert.equal(posted.invoice.amountCents, 10000);
    assert.equal(posted.invoice.payments.length, 1);
    assert.equal(posted.invoice.payments[0].reference, receipt);
    assert.equal(
      await db.visit.count({
        where: { patientId: posted.invoice.visit.patientId },
      }),
      1,
    );
    const contradictory = structuredClone(callback);
    const receiptItem = contradictory.Body.stkCallback.CallbackMetadata.Item[0];
    receiptItem.Value = 'OTHERRECEIPT123';
    await other.callback(token, contradictory);
    const preserved = await db.mpesaAttempt.findUniqueOrThrow({
      where: { id: attempt.id },
    });
    assert.equal(preserved.status, 'CONFIRMED');
    assert.match(preserved.reconciliationIssue, /OTHERRECEIPT123/);
    assert.equal(
      await db.payment.count({ where: { invoiceId: posted.invoice.id } }),
      1,
    );

    const cancelledToken = 'f'.repeat(64);
    const cancelled = await db.mpesaAttempt.create({
      data: {
        createdById: actor.id,
        phone: '254712345678',
        amount: 100,
        tokenHash: createHash('sha256').update(cancelledToken).digest('hex'),
        checkoutId: 'cancelled-' + randomUUID(),
        status: 'CANCELLED',
      },
    });
    contradictory.Body.stkCallback.CheckoutRequestID = cancelled.checkoutId;
    await other.callback(cancelledToken, contradictory);
    const mismatch = await db.mpesaAttempt.findUniqueOrThrow({
      where: { id: cancelled.id },
    });
    assert.equal(mismatch.status, 'RECONCILIATION_REQUIRED');
    assert.equal(mismatch.invoiceId, null);
    assert.match(mismatch.reconciliationIssue, /earlier terminal outcome/);
    const reviewer = await db.user.create({
      data: {
        email: `review-${randomUUID()}@example.test`,
        firstName: 'Review',
        lastName: 'Fixture',
        role: 'ACCOUNTANT',
        passwordHash: 'unused',
      },
    });
    ids.reviewer = reviewer.id;
    const finance = { sub: reviewer.id, role: reviewer.role };
    const patient = await db.patient.create({
      data: {
        firstName: 'Original',
        lastName: 'Patient',
        idNumber: String(Number(nationalId) + 1),
      },
    });
    ids.permanent = patient.id;
    const archived = await db.patient.create({
      data: {
        firstName: 'Archived',
        lastName: 'Fixture',
        archivedAt: new Date(),
      },
    });
    ids.archived = archived.id;
    const permanentCheckout = 'existing-' + randomUUID();
    const permanentRef =
      'EXIST' + randomUUID().replaceAll('-', '').slice(0, 15).toUpperCase();
    const rawToken =
      randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    const permanent = await db.mpesaAttempt.create({
      data: {
        createdById: actor.id,
        checkoutId: permanentCheckout,
        status: 'PENDING',
        tokenHash: createHash('sha256').update(rawToken).digest('hex'),
        phone: '254712345678',
        amount: 100,
        pendingPatient: {
          firstName: 'Updated',
          lastName: 'Patient',
          idNumber: patient.idNumber,
          medicalAlerts: 'fixture secret',
        },
      },
    });
    const recoveryCallback = structuredClone(callback);
    recoveryCallback.Body.stkCallback.CheckoutRequestID = permanentCheckout;
    recoveryCallback.Body.stkCallback.CallbackMetadata.Item[0].Value =
      permanentRef;
    await assert.rejects(service.callback(rawToken, recoveryCallback), {
      status: 503,
    });
    assert.equal(
      (await service.reviewDetail(permanent.id, finance)).status,
      'VERIFIED_PENDING_POSTING',
    );
    const association = {
      patientId: patient.id,
      reason: 'Compared the official identity record.',
    };
    await assert.rejects(
      service.associatePatient(permanent.id, association, user),
      { status: 403 },
    );
    await assert.rejects(
      service.associatePatient(
        permanent.id,
        { ...association, patientId: archived.id },
        finance,
      ),
      { status: 400 },
    );

    await db.$executeRawUnsafe(`
      CREATE FUNCTION cms8a_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.action = 'MPESA_RECONCILIATION_POSTED' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF;
        RETURN NEW; END $$`);
    try {
      await db.$executeRawUnsafe(
        'CREATE TRIGGER cms8a_fail_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION cms8a_fail_audit()',
      );
      await assert.rejects(
        service.associatePatient(permanent.id, association, finance),
      );
      assert.equal(
        await db.payment.count({ where: { reference: permanentRef } }),
        0,
      );
      assert.equal(
        await db.visit.count({ where: { patientId: patient.id } }),
        0,
      );
      assert.equal(
        await db.mpesaReview.count({ where: { attemptId: permanent.id } }),
        0,
      );
    } finally {
      await db.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS cms8a_fail_audit ON "AuditLog"',
      );
      await db.$executeRawUnsafe('DROP FUNCTION cms8a_fail_audit()');
    }

    const secondReviewer = await db.user.create({
      data: {
        email: `second-review-${randomUUID()}@example.test`,
        firstName: 'Second',
        lastName: 'Reviewer',
        role: 'ACCOUNTANT',
        passwordHash: 'unused',
      },
    });
    ids.secondReviewer = secondReviewer.id;
    const alternative = await db.patient.create({
      data: { firstName: 'Alternate', lastName: 'Patient' },
    });
    ids.alternative = alternative.id;
    await db.mpesaAttempt.update({
      where: { id: permanent.id },
      data: { updatedAt: new Date(0) },
    });
    const secondFinance = { sub: secondReviewer.id, role: secondReviewer.role };
    const race = await Promise.allSettled([
      service.associatePatient(permanent.id, association, finance),
      other.associatePatient(
        permanent.id,
        { ...association, patientId: alternative.id },
        secondFinance,
      ),
      other.associatePatient(permanent.id, association, secondFinance),
      other.callback(rawToken, recoveryCallback),
      service.status(permanent.id),
    ]);
    assert.equal(
      race.slice(0, 3).filter((result) => result.status === 'fulfilled').length,
      1,
    );
    await assert.rejects(
      other.associatePatient(permanent.id, association, finance),
      { status: 409 },
    );
    const associated = await service.reviewDetail(permanent.id, finance);
    const winner = race[1].status === 'fulfilled' ? alternative : patient;
    assert.equal(associated.invoice.visit.patientId, winner.id);
    assert.equal(
      associated.reviews.filter((entry) => entry.kind === 'PATIENT_ASSOCIATED')
        .length,
      1,
    );
    assert.equal(
      await db.visit.count({
        where: { patientId: { in: [patient.id, alternative.id] } },
      }),
      1,
    );
    assert.equal(
      await db.patient.count({ where: { idNumber: patient.idNumber } }),
      1,
    );
    assert.equal(
      (await db.patient.findUniqueOrThrow({ where: { id: patient.id } }))
        .firstName,
      'Original',
    );
    assert.equal(
      (await db.mpesaAttempt.findUniqueOrThrow({ where: { id: permanent.id } }))
        .pendingPatient.medicalAlerts,
      undefined,
    );

    const portal = new PatientPortalService(db);
    ids.portalAccounts = [];
    for (const target of [patient, alternative]) {
      const account = await db.user.create({
        data: {
          email: `reconciled-portal-${randomUUID()}@example.test`,
          firstName: 'Portal',
          lastName: 'Fixture',
          role: 'PATIENT',
          patientId: target.id,
          passwordHash: 'unused',
        },
      });
      ids.portalAccounts.push(account.id);
      const view = await portal.portal({
        sub: account.id,
        role: account.role,
        sessionVersion: account.sessionVersion,
      });
      const payments = view.visits.flatMap((visit) =>
        visit.invoices.flatMap((invoice) => invoice.payments),
      );
      assert.equal(
        payments.filter((payment) => payment.reference === permanentRef).length,
        target.id === winner.id ? 1 : 0,
      );
      assert.doesNotMatch(
        JSON.stringify(view),
        /Compared the official identity record/,
      );
    }

    const ledger = operationsFixture(db);
    const initialCollections = (await ledger.reports(finance)).collectedCents;
    const evidenceCheckout = 'missing-' + randomUUID();
    const evidenceToken =
      randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    const pending = await db.mpesaAttempt.create({
      data: {
        createdById: actor.id,
        status: 'UNKNOWN',
        phone: '254712345678',
        amount: 100,
        tokenHash: createHash('sha256').update(evidenceToken).digest('hex'),
        pendingPatient: { firstName: 'Evidence', lastName: 'Fixture' },
      },
    });
    const statement = {
      source: 'PROVIDER_STATEMENT',
      sourceReference: 'Synthetic statement line 11',
      receipt:
        'STATEMENT' +
        randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase(),
      occurredAt: new Date(Date.now() - 1000).toISOString(),
      reason: 'Reviewed the official statement record.',
    };
    const mismatchEvidence = await service.recordEvidence(
      { ...statement, checkoutId: evidenceCheckout, receivedCents: 12500 },
      finance,
    );
    const finding = {
      reason: 'Matched the external payment in the statement.',
    };
    const held = await service.applyEvidence(
      pending.id,
      { ...finding, evidenceId: mismatchEvidence.id },
      finance,
    );
    assert.match(held.reconciliationIssue, /differs.*unapplied/);
    assert.equal(held.invoice, null);
    assert.equal(
      (
        await db.mpesaReview.findUniqueOrThrow({
          where: { id: mismatchEvidence.id },
        })
      ).attemptId,
      null,
    );
    const missingCheckout = await service.recordEvidence(
      { ...statement, receivedCents: 10000 },
      finance,
    );
    assert.match(
      (
        await service.applyEvidence(
          pending.id,
          { ...finding, evidenceId: missingCheckout.id },
          finance,
        )
      ).reconciliationIssue,
      /checkout/,
    );
    const duplicate = await service.recordEvidence(
      {
        ...statement,
        checkoutId: evidenceCheckout,
        receivedCents: 10000,
        receipt: permanentRef.toLowerCase(),
      },
      finance,
    );
    assert.match(
      (
        await service.applyEvidence(
          pending.id,
          { ...finding, evidenceId: duplicate.id },
          finance,
        )
      ).reconciliationIssue,
      /already belongs/,
    );
    const official = await service.recordEvidence(
      { ...statement, checkoutId: evidenceCheckout, receivedCents: 10000 },
      finance,
    );
    const uncorrelated = await service.applyEvidence(
      pending.id,
      { ...finding, evidenceId: official.id },
      finance,
    );
    assert.equal(uncorrelated.status, 'RECONCILIATION_REQUIRED');
    assert.equal(uncorrelated.checkoutId, null);
    assert.match(uncorrelated.reconciliationIssue, /checkout/);

    // A provider cancellation response cannot authorize a second prompt
    // once a success callback reports disputed transaction details.
    const disputedCheckout = 'disputed-' + randomUUID();
    const disputedToken =
      randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    const disputed = await db.mpesaAttempt.create({
      data: {
        createdById: actor.id,
        status: 'PENDING',
        checkoutId: disputedCheckout,
        phone: '254712345678',
        amount: 100,
        tokenHash: createHash('sha256').update(disputedToken).digest('hex'),
      },
    });
    outcomes.set(disputedCheckout, '1032');
    await assert.rejects(
      other.callback(disputedToken, {
        Body: {
          stkCallback: { CheckoutRequestID: disputedCheckout, ResultCode: 0 },
        },
      }),
      { status: 503 },
    );
    await db.mpesaAttempt.update({
      where: { id: disputed.id },
      data: { updatedAt: new Date(0) },
    });
    const disputedStatus = await service.status(disputed.id);
    assert.equal(disputedStatus.status, 'PENDING');
    assert.match(disputedStatus.message, /Do not resend/);

    const incompleteCallback = {
      Body: {
        stkCallback: { CheckoutRequestID: evidenceCheckout, ResultCode: 0 },
      },
    };
    await assert.rejects(other.callback(evidenceToken, incompleteCallback), {
      status: 503,
    });
    await assert.rejects(other.callback(evidenceToken, incompleteCallback), {
      status: 503,
    });
    assert.equal(
      await db.auditLog.count({
        where: {
          action: 'MPESA_CALLBACK_EVIDENCE_REJECTED',
          entityId: pending.id,
        },
      }),
      1,
    );
    const ready = await service.applyEvidence(
      pending.id,
      { ...finding, evidenceId: official.id },
      finance,
    );
    assert.equal(ready.status, 'VERIFIED_PENDING_POSTING');
    assert.ok(ready.providerVerifiedAt);
    assert.equal(ready.callbackReceipt, null);
    assert.equal(
      (await ledger.reports(finance)).collectedCents,
      initialCollections,
    );
    const conflictingReviewedReceipt = structuredClone(callback);
    conflictingReviewedReceipt.Body.stkCallback.CheckoutRequestID =
      evidenceCheckout;
    conflictingReviewedReceipt.Body.stkCallback.CallbackMetadata.Item[0].Value =
      'CONFLICTING123';
    await other.callback(evidenceToken, conflictingReviewedReceipt);
    await other.callback(evidenceToken, conflictingReviewedReceipt);
    assert.equal(
      await db.auditLog.count({
        where: {
          action: 'MPESA_CALLBACK_EVIDENCE_CONFLICT',
          entityId: pending.id,
        },
      }),
      1,
    );
    let afterConflict = await service.reviewDetail(pending.id, finance);
    assert.equal(afterConflict.status, 'RECONCILIATION_REQUIRED');
    assert.equal(afterConflict.callbackReceipt, null);
    assert.match(afterConflict.reconciliationIssue, /CONFLICTING123/);
    assert.equal(
      await db.payment.count({ where: { reference: statement.receipt } }),
      0,
    );
    await service.applyEvidence(
      pending.id,
      { ...finding, evidenceId: official.id },
      finance,
    );
    await db.mpesaAttempt.update({
      where: { id: pending.id },
      data: { updatedAt: new Date(0) },
    });
    assert.equal(
      (await other.status(pending.id, reviewer.id)).status,
      'CONFIRMED',
    );
    assert.equal(
      await db.payment.count({ where: { reference: statement.receipt } }),
      1,
    );
    assert.equal(
      (await db.mpesaReview.findUniqueOrThrow({ where: { id: official.id } }))
        .attemptId,
      pending.id,
    );
    await other.callback(evidenceToken, conflictingReviewedReceipt);
    afterConflict = await service.reviewDetail(pending.id, finance);
    assert.equal(afterConflict.status, 'CONFIRMED');
    assert.match(afterConflict.reconciliationIssue, /CONFLICTING123/);
    assert.equal(
      (await ledger.reports(finance)).collectedCents,
      initialCollections + 10000,
    );
    assert.deepEqual(queries, [
      checkoutId,
      permanentCheckout,
      disputedCheckout,
      evidenceCheckout,
      evidenceCheckout,
    ]);
  },
);

test(
  'unpaid consultation registers once under concurrent reception replay and leaves billing separate',
  { timeout: 15000 },
  async () => {
    const { PatientsService } = require('../dist/patients/patients.service');
    const first = testDatabase();
    const second = testDatabase();
    const actor = await first.user.create({
      data: {
        email: `cash-intake-${randomUUID()}@example.test`,
        role: 'RECEPTIONIST',
        firstName: 'Reception',
        lastName: 'Fixture',
        passwordHash: 'unused',
      },
    });
    const data = {
      firstName: 'Cash',
      lastName: 'Intakefixture',
      operationId: randomUUID(),
    };
    try {
      const firstIntake = new PatientsService(first);
      const secondIntake = new PatientsService(second);
      const [left, right] = await Promise.all([
        firstIntake.unpaidConsultation(data, actor.id),
        secondIntake.unpaidConsultation(data, actor.id),
      ]);
      assert.deepEqual(left, right);
      assert.equal(await first.visit.count({ where: { id: left.id } }), 1);
      assert.equal(
        await first.auditLog.count({ where: { userId: actor.id } }),
        2,
      );
      assert.equal(
        await first.invoice.count({ where: { visitId: left.id } }),
        0,
      );
      assert.equal(
        await first.mpesaAttempt.count({ where: { createdById: actor.id } }),
        0,
      );
      await assert.rejects(
        firstIntake.unpaidConsultation(
          { ...data, firstName: 'Changed' },
          actor.id,
        ),
        { status: 409 },
      );
    } finally {
      const visit = await first.visit.findUnique({
        where: { id: data.operationId },
      });
      if (visit) {
        await first.workflowEvent.deleteMany({ where: { visitId: visit.id } });
        await first.visit.delete({ where: { id: visit.id } });
        await first.patient.delete({ where: { id: visit.patientId } });
      }
      await first.auditLog.deleteMany({ where: { userId: actor.id } });
      await first.user.delete({ where: { id: actor.id } });
      await Promise.all([first.$disconnect(), second.$disconnect()]);
    }
  },
);
