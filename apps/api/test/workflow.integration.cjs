const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { operationsFixture } = require('./operations-fixture.cjs');
const { PatientsService } = require('../dist/patients/patients.service');
const { VisitsService } = require('../dist/visits/visits.service');

test('PostgreSQL patient-to-discharge workflow, rollback and concurrent payments', async () => {
  assert.equal(
    process.env.CMS_TEST_DATABASE,
    'true',
    'Set CMS_TEST_DATABASE=true only for a disposable test database.',
  );
  assert.match(
    new URL(process.env.DATABASE_URL).pathname,
    /_test$/,
    'Integration tests require a database name ending in _test.',
  );
  const db = new PrismaClient();
  const ops = operationsFixture(db);
  const patients = new PatientsService(db);
  const visits = new VisitsService(db);
  let actor, patient, visit, stock;
  try {
    actor = await db.user.create({
      data: {
        email: `integration-${randomUUID()}@example.test`,
        passwordHash: 'unused-test-only',
        firstName: 'Test',
        lastName: 'Operator',
        role: 'SUPER_ADMIN',
      },
    });
    const user = { sub: actor.id, role: actor.role };
    patient = await patients.create(
      { firstName: 'Integration', lastName: 'Patient' },
      actor.id,
      'SUPER_ADMIN',
    );
    visit = await visits.create(
      {
        patientId: patient.id,
        type: 'OUTPATIENT',
        reason: 'Integration check',
      },
      actor.id,
      'SUPER_ADMIN',
    );
    await visits.updateStatus(
      visit.id,
      { status: 'IN_PROGRESS' },
      actor.id,
      'SUPER_ADMIN',
    );
    await ops.care(
      {
        visitId: visit.id,
        department: 'TRIAGE',
        summary: 'Vitals recorded',
        details: { temperature: 37, pulse: 80 },
      },
      user,
    );
    // Compare every returned field against the original nested projection.
    const day = new Date(visit.arrivedAt.getTime() + 3 * 3600000)
      .toISOString()
      .slice(0, 10);
    const period = { from: day, to: day, status: 'IN_PROGRESS' };
    const flow = await ops.patientFlow(user, period);
    const name = { select: { firstName: true, lastName: true } };
    const projected = await db.visit.findUniqueOrThrow({
      where: { id: visit.id },
      select: {
        id: true,
        visitNumber: true,
        arrivedAt: true,
        status: true,
        patient: {
          select: {
            id: true,
            patientNumber: true,
            firstName: true,
            lastName: true,
          },
        },
        createdBy: name,
        workflowEvents: {
          orderBy: { changedAt: 'asc' },
          select: { toStatus: true, changedAt: true, changedBy: name },
        },
        careEntries: {
          orderBy: { createdAt: 'asc' },
          select: { department: true, createdAt: true, author: name },
        },
      },
    });
    assert.deepEqual(
      flow.visits.find((row) => row.id === visit.id),
      projected,
    );
    assert.ok(flow.visits.every((row) => row.status === 'IN_PROGRESS'));
    assert.ok(
      !(
        await ops.patientFlow(user, { ...period, status: 'REGISTERED' })
      ).visits.some((row) => row.id === visit.id),
    );
    await assert.rejects(
      ops.patientFlow({ ...user, role: 'RECEPTIONIST' }, period),
      { status: 403 },
    );
    const lab = await ops.lab(
      { visitId: visit.id, testName: 'Test order' },
      user,
    );
    await ops.result(lab.id, 'Test result', user);
    stock = await ops.stock(
      {
        name: `Test medicine ${randomUUID()}`,
        batch: 'test',
        expiresAt: new Date(Date.now() + 86400000 * 90).toISOString(),
        quantity: 10,
        reorderLevel: 2,
      },
      user,
    );
    const rx = await ops.prescribe(
      {
        visitId: visit.id,
        stockItemId: stock.id,
        quantity: 2,
        instructions: 'Integration only',
      },
      user,
    );
    await ops.dispense(rx.id, user);
    assert.equal(
      (await db.stockItem.findUnique({ where: { id: stock.id } })).quantity,
      8,
    );
    await assert.rejects(ops.dispense(rx.id, user), { status: 409 });
    const invoice = await ops.invoice(
      {
        visitId: visit.id,
        description: 'Integration charge',
        amountCents: 10000,
      },
      user,
    );
    const results = await Promise.allSettled(
      [1, 2].map((i) =>
        ops.payment(
          invoice.id,
          {
            amountCents: 7500,
            method: 'CASH',
            reference: `integration-${randomUUID()}`,
          },
          user,
        ),
      ),
    );
    assert.equal(
      results.filter((r) => r.status === 'fulfilled').length,
      1,
      'Only one concurrent payment may commit.',
    );
    assert.equal(
      (
        await db.payment.aggregate({
          where: { invoiceId: invoice.id },
          _sum: { amountCents: true },
        })
      )._sum.amountCents,
      7500,
    );
    const audits = await db.auditLog.count({
      where: { userId: actor.id, action: 'PAYMENT_RECORDED' },
    });
    assert.equal(audits, 1, 'Rejected payment must not add an audit entry.');
    await ops.payment(
      invoice.id,
      {
        amountCents: 2500,
        method: 'CASH',
        reference: `integration-${randomUUID()}`,
      },
      user,
    );
    await visits.updateStatus(
      visit.id,
      { status: 'COMPLETED' },
      actor.id,
      'SUPER_ADMIN',
    );
    await visits.updateStatus(
      visit.id,
      { status: 'DISCHARGED' },
      actor.id,
      'SUPER_ADMIN',
    );
    await assert.rejects(
      ops.care(
        {
          visitId: visit.id,
          department: 'CLINICAL',
          summary: 'Closed',
          details: {},
        },
        user,
      ),
      { status: 400 },
    );
    assert.equal((await visits.history(visit.id)).length, 4);
  } finally {
    if (actor)
      await db.$transaction(async (tx) => {
        if (visit) {
          await tx.payment.deleteMany({
            where: { invoice: { visitId: visit.id } },
          });
          await tx.invoice.deleteMany({ where: { visitId: visit.id } });
          await tx.stockMovement.deleteMany({
            where: { prescription: { visitId: visit.id } },
          });
          await tx.prescription.deleteMany({ where: { visitId: visit.id } });
          await tx.labOrder.deleteMany({ where: { visitId: visit.id } });
          await tx.careEntry.deleteMany({ where: { visitId: visit.id } });
          await tx.workflowEvent.deleteMany({ where: { visitId: visit.id } });
          await tx.visit.delete({ where: { id: visit.id } });
        }
        if (stock) {
          await tx.stockMovement.deleteMany({
            where: { stockItemId: stock.id },
          });
          await tx.stockItem.delete({ where: { id: stock.id } });
        }
        if (patient) await tx.patient.delete({ where: { id: patient.id } });
        await tx.auditLog.deleteMany({ where: { userId: actor.id } });
        await tx.user.delete({ where: { id: actor.id } });
      });
    await db.$disconnect();
  }
});
