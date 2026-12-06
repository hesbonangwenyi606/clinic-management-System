const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { PrivacyService } = require('../dist/privacy/privacy.service');
const {
  AuditedTransaction,
} = require('../dist/prisma/audited-transaction.service');
const { PatientsService } = require('../dist/patients/patients.service');

test('privacy request attribution, scoped export, archival, and required audit rollback', async () => {
  assert.equal(process.env.CMS_TEST_DATABASE, 'true');
  assert.match(new URL(process.env.DATABASE_URL).pathname, /_test$/);
  const db = new PrismaClient();
  const service = new PrivacyService(db, new AuditedTransaction(db));
  const patientIds = [];
  let employee;
  try {
    employee = await db.user.create({
      data: {
        email: `privacy-${randomUUID()}@example.test`,
        firstName: 'Privacy',
        lastName: 'Reviewer',
        role: 'SUPER_ADMIN',
        passwordHash: 'SYNTHETIC-SECRET-DO-NOT-EXPORT',
      },
    });
    const actor = { sub: employee.id, role: employee.role };
    const patient = await db.patient.create({
      data: { firstName: 'Privacy', lastName: 'Selected' },
    });
    patientIds.push(patient.id);
    const unrelated = await db.patient.create({
      data: { firstName: 'Unrelated', lastName: 'PRIVATE-SCOPE-MARKER' },
    });
    patientIds.push(unrelated.id);
    const visit = await db.visit.create({
      data: {
        patientId: patient.id,
        createdById: employee.id,
        type: 'OUTPATIENT',
        reason: 'Privacy fixture visit',
      },
    });
    await db.labOrder.createMany({
      data: [
        {
          visitId: visit.id,
          testName: 'Unreleased fixture',
          status: 'REQUESTED',
          result: 'UNRELEASED-RESULT-MARKER',
          requestedBy: employee.id,
        },
        {
          visitId: visit.id,
          testName: 'Released fixture',
          status: 'RESULTED',
          result: 'RELEASED-RESULT-MARKER',
          requestedBy: employee.id,
        },
      ],
    });

    const copy = await service.export(patient.id, {}, actor);
    assert.equal(JSON.parse(copy).patient.patientNumber, patient.patientNumber);
    assert.equal(JSON.parse(copy).patient.visits.length, 1);
    assert.match(copy, /RELEASED-RESULT-MARKER/);
    assert.doesNotMatch(
      copy,
      /UNRELEASED-RESULT-MARKER|PRIVATE-SCOPE-MARKER|SECRET-DO-NOT-EXPORT/,
    );
    const audits = await db.auditLog.findMany({
      where: { userId: actor.sub, action: 'PATIENT_DATA_EXPORT_GENERATED' },
    });
    assert.equal(audits.length, 1);
    assert.equal(audits[0].entityId, patient.id);
    await assert.rejects(
      service.export(
        patient.id,
        { from: '2026-01-02', before: '2026-01-01' },
        actor,
      ),
      { status: 400 },
    );

    const opened = await service.open(
      unrelated.id,
      { category: 'ERASURE' },
      actor,
    );
    assert.equal(opened.receivedById, actor.sub);
    await assert.rejects(
      service.review(
        opened.id,
        { status: 'COMPLETED', resolutionSummary: 'Synthetic resolution' },
        actor,
      ),
      { status: 400 },
    );
    const reviewed = await service.review(
      opened.id,
      { status: 'DECLINED', resolutionSummary: 'Synthetic retention decision' },
      actor,
    );
    assert.equal(reviewed.reviewedById, actor.sub);
    assert.equal(reviewed.status, 'DECLINED');
    await assert.rejects(
      service.review(opened.id, { status: 'IN_REVIEW' }, actor),
      { status: 409 },
    );
    assert.equal(await db.patient.count({ where: { id: unrelated.id } }), 1);
    assert.equal(await db.visit.count({ where: { id: visit.id } }), 1);
    assert.equal((await service.list(unrelated.id)).items.length, 1);
    await assert.rejects(service.list(patient.id, opened.id), { status: 400 });

    const removed = await new PatientsService(db).remove(
      unrelated.id,
      actor.sub,
    );
    assert.equal(removed.deleted, false);
    const archived = await service.list(unrelated.id);
    assert.ok(archived.patient.archivedAt);
    assert.equal(archived.items[0].id, opened.id);

    const missingActor = { ...actor, sub: randomUUID() };
    const requestCount = await db.privacyRequest.count({
      where: { patientId: patient.id },
    });
    await assert.rejects(
      service.open(patient.id, { category: 'ACCESS' }, missingActor),
    );
    await assert.rejects(service.export(patient.id, {}, missingActor));
    assert.equal(
      await db.privacyRequest.count({ where: { patientId: patient.id } }),
      requestCount,
    );
    assert.equal(
      await db.auditLog.count({
        where: { userId: actor.sub, action: 'PATIENT_DATA_EXPORT_GENERATED' },
      }),
      1,
    );

    await db.$executeRaw`ALTER TABLE "AuditLog" ADD CONSTRAINT "PrivacyIntegrationRejectAudit"
      CHECK ("action" <> 'PRIVACY_REQUEST_OPENED') NOT VALID`;
    try {
      await assert.rejects(
        service.open(patient.id, { category: 'COPY' }, actor),
      );
      assert.equal(
        await db.privacyRequest.count({ where: { patientId: patient.id } }),
        requestCount,
      );
    } finally {
      await db.$executeRaw`ALTER TABLE "AuditLog" DROP CONSTRAINT "PrivacyIntegrationRejectAudit"`;
    }
  } finally {
    if (patientIds.length) {
      const ids = { in: patientIds };
      await db.privacyRequest.deleteMany({ where: { patientId: ids } });
      await db.labOrder.deleteMany({ where: { visit: { patientId: ids } } });
      await db.visit.deleteMany({ where: { patientId: ids } });
      await db.patient.deleteMany({ where: { id: ids } });
    }
    if (employee) {
      await db.auditLog.deleteMany({ where: { userId: employee.id } });
      await db.user.delete({ where: { id: employee.id } });
    }
    await db.$disconnect();
  }
});
