'use strict';
// Checks the running local API with temporary accounts and removes only its own records.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
require('dotenv').config({ path: resolve(__dirname, '../../../.env') });
const { PrismaClient } = require('@prisma/client');
const { JwtService } = require('@nestjs/jwt');
const { hash, compare } = require('bcryptjs');
const db = new PrismaClient();
const jwt = new JwtService({ secret: process.env.JWT_SECRET });
const base = `http://localhost:${process.env.CMS_API_PORT || 3001}/api/v1`;
const users = [];
let patientId, visitId, stockItemId;
let checks = 0;
async function request(actor, method, path, status, body) {
  const response = await fetch(base + path, {
    method,
    headers: {
      Cookie: `cms_session=${actor.token}`,
      Origin: process.env.CMS_WEB_ORIGIN,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  assert.equal(
    response.status,
    status,
    `${actor.role} ${method} ${path}: ${JSON.stringify(result)}`,
  );
  checks++;
  return result;
}
// This expected matrix comes from the approved clinician policy, not the policy module.
const expectedDepartments = ['TRIAGE', 'CLINICAL', 'RECOVERY'];

function visitRecords(visitId, stockItemId) {
  const where = { visitId };
  const orderBy = { id: 'asc' };
  return Promise.all([
    db.visit.findUniqueOrThrow({ where: { id: visitId } }),
    db.careEntry.findMany({
      where,
      orderBy,
      include: { amendments: { orderBy } },
    }),
    db.prescription.findMany({ where, orderBy }),
    db.stockItem.findUniqueOrThrow({
      where: { id: stockItemId },
      include: { movements: { orderBy } },
    }),
    db.invoice.findMany({
      where,
      orderBy,
      include: { payments: { orderBy, include: { reversal: true } } },
    }),
  ]);
}

async function main() {
  const database =
    process.env.DATABASE_URL && new URL(process.env.DATABASE_URL);
  if (
    process.env.CMS_TEST_DATABASE !== 'true' ||
    !database ||
    !decodeURIComponent(database.pathname).endsWith('_test')
  ) {
    throw Error(
      'Access checks require CMS_TEST_DATABASE=true and a disposable database ending in _test.',
    );
  }
  try {
    const passwordHash = await hash(randomUUID(), 4);
    for (const role of [
      'SUPER_ADMIN',
      'CLINIC_ADMIN',
      'RECEPTIONIST',
      'CLINICIAN_1',
      'CLINICIAN_2',
      'CLINICIAN_3',
    ]) {
      const user = await db.user.create({
        data: {
          email: `permission-check-${randomUUID()}@example.test`,
          passwordHash,
          firstName: 'Permission',
          lastName: 'Check',
          role,
        },
      });
      users.push({
        ...user,
        token: jwt.sign({ sub: user.id }, { expiresIn: '5m' }),
      });
    }
    const [admin, clinicAdmin, reception, ...clinicians] = users;
    const employeePassword = 'Aa' + randomUUID();
    const employee = await request(admin, 'POST', '/operations/staff', 201, {
      firstName: 'Employee',
      lastName: 'Verification',
      email: `employee-check-${randomUUID()}@example.test`,
      password: employeePassword,
      role: 'RECEPTIONIST',
    });
    users.push(employee);
    assert.equal(employee.password, undefined);
    assert.equal(employee.passwordHash, undefined);
    const savedEmployee = await db.user.findUnique({
      where: { id: employee.id },
    });
    assert.equal(
      await compare(employeePassword, savedEmployee.passwordHash),
      true,
    );
    const login = await fetch(base + '/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: process.env.CMS_WEB_ORIGIN,
      },
      body: JSON.stringify({
        email: employee.email,
        password: employeePassword,
      }),
    });
    assert.equal(
      login.status,
      201,
      'The newly created employee must be able to sign in.',
    );
    checks++;
    const loginResult = await login.json();
    assert.equal(loginResult.user.role, 'RECEPTIONIST');
    employee.token = login.headers
      .get('set-cookie')
      .split(';')[0]
      .split('=')
      .slice(1)
      .join('=');
    await request(employee, 'GET', '/patients', 200);
    await request(employee, 'GET', '/operations/staff', 403);
    await request(reception, 'POST', '/operations/staff', 403, {
      firstName: 'Forbidden',
      lastName: 'Write',
      email: `forbidden-${randomUUID()}@example.test`,
      password: employeePassword,
      role: 'RECEPTIONIST',
    });
    const newEmail = `updated-employee-${randomUUID()}@example.test`;
    await request(admin, 'PATCH', '/operations/staff/' + employee.id, 200, {
      firstName: 'Updated',
      lastName: 'Employee',
      email: newEmail,
    });
    employee.email = newEmail;
    await request(employee, 'PATCH', '/operations/staff/' + employee.id, 403, {
      firstName: 'Forbidden',
      lastName: 'Change',
      email: newEmail,
    });
    await request(admin, 'PATCH', '/operations/staff/' + employee.id, 409, {
      firstName: 'Updated',
      lastName: 'Employee',
      email: admin.email,
    });
    const newPassword = 'Aa' + randomUUID();
    await request(
      admin,
      'POST',
      '/operations/staff/' + employee.id + '/password',
      201,
      { password: newPassword },
    );
    await request(employee, 'GET', '/auth/me', 401);
    async function employeeLogin(password, expected) {
      const response = await fetch(base + '/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: process.env.CMS_WEB_ORIGIN,
        },
        body: JSON.stringify({ email: newEmail, password }),
      });
      assert.equal(response.status, expected);
      checks++;
      if (response.ok)
        employee.token = response.headers
          .get('set-cookie')
          .split(';')[0]
          .split('=')
          .slice(1)
          .join('=');
    }
    await employeeLogin(employeePassword, 401);
    await employeeLogin(newPassword, 201);
    await request(employee, 'GET', '/auth/me', 200);
    await request(
      admin,
      'POST',
      '/operations/staff/' + employee.id + '/deactivate',
      201,
    );
    await request(employee, 'GET', '/auth/me', 401);
    await request(
      admin,
      'POST',
      '/operations/staff/' + employee.id + '/reactivate',
      201,
    );
    await request(employee, 'GET', '/auth/me', 401);
    await employeeLogin(newPassword, 201);
    await request(employee, 'GET', '/auth/me', 200);
    const unused = await request(admin, 'POST', '/operations/staff', 201, {
      firstName: 'Unused',
      lastName: 'Employee',
      email: `unused-${randomUUID()}@example.test`,
      password: employeePassword,
      role: 'RECEPTIONIST',
    });
    users.push(unused);
    const removal = await request(
      admin,
      'DELETE',
      '/operations/staff/' + unused.id,
      200,
    );
    assert.equal(removal.deleted, true);
    assert.equal(await db.user.findUnique({ where: { id: unused.id } }), null);
    await request(admin, 'DELETE', '/operations/staff/' + admin.id, 400);
    await request(clinicAdmin, 'DELETE', '/operations/staff/' + admin.id, 403);
    await db.auditLog.create({
      data: {
        userId: employee.id,
        action: 'EMPLOYEE_TEST_ACTIVITY',
        entityType: 'User',
        entityId: employee.id,
      },
    });
    const retained = await request(
      admin,
      'DELETE',
      '/operations/staff/' + employee.id,
      200,
    );
    assert.equal(retained.deleted, false);
    assert.equal(
      (await db.user.findUnique({ where: { id: employee.id } })).active,
      false,
    );
    assert.equal(
      await db.auditLog.count({
        where: { userId: employee.id, action: 'EMPLOYEE_TEST_ACTIVITY' },
      }),
      1,
    );
    const areas = [
      'care',
      'labs',
      'stock',
      'movements',
      'prescriptions',
      'invoices',
      'appointments',
      'expenses',
      'staff',
      'reports',
      'audit',
    ];
    for (const actor of [admin, clinicAdmin])
      for (const area of areas)
        await request(actor, 'GET', `/operations/${area}`, 200);
    const filtered = await request(
      admin,
      'GET',
      '/operations/reports?from=2026-11-16&to=2026-11-16&status=COMPLETED&department=CLINICAL&method=CASH',
      200,
    );
    assert.equal(filtered.filters.timezone, 'Africa/Nairobi');
    const period = {
      gte: new Date('2026-11-15T21:00:00Z'),
      lt: new Date('2026-11-16T21:00:00Z'),
    };
    assert.equal(
      filtered.patients,
      await db.patient.count({ where: { createdAt: period } }),
    );
    const invoices = await db.invoice.aggregate({
      _sum: { amountCents: true },
    });
    const payments = await db.payment.aggregate({
      _sum: { amountCents: true },
    });
    assert.equal(
      filtered.outstandingCents,
      (invoices._sum.amountCents ?? 0) - (payments._sum.amountCents ?? 0),
    );
    const cash = await db.payment.aggregate({
      where: { createdAt: period, method: 'CASH' },
      _sum: { amountCents: true },
    });
    assert.equal(filtered.collectedCents, cash._sum.amountCents ?? 0);
    assert.ok(filtered.visits.every((v) => v.status === 'COMPLETED'));
    assert.ok(filtered.departments.every((d) => d.department === 'CLINICAL'));
    await request(
      admin,
      'GET',
      '/operations/reports?from=2026-11-17&to=2026-11-16',
      400,
    );
    await request(admin, 'GET', '/operations/reports?from=2026-02-30', 400);
    await request(admin, 'GET', '/operations/reports?status=INVALID', 400);
    await request(admin, 'GET', '/operations/reports?method=INVALID', 400);
    const patient = await request(reception, 'POST', '/patients', 201, {
      firstName: 'Permission',
      lastName: 'Check',
    });
    patientId = patient.id;
    const visit = await request(reception, 'POST', '/visits', 201, {
      patientId,
      type: 'OUTPATIENT',
      reason: 'Temporary permission verification',
    });
    visitId = visit.id;
    await request(reception, 'GET', `/patients/${patientId}`, 200);
    await request(reception, 'PATCH', `/patients/${patientId}`, 200, {
      firstName: 'Updated',
      lastName: 'Patient',
      phone: '0700000000',
    });
    const edited = await request(admin, 'GET', `/patients/${patientId}`, 200);
    assert.equal(edited.firstName, 'Updated');
    await request(reception, 'DELETE', `/patients/${patientId}`, 403);
    for (const clinician of clinicians) {
      await request(clinician, 'PATCH', `/patients/${patientId}`, 403, {
        firstName: 'Forbidden',
        lastName: 'Change',
      });
      await request(clinician, 'DELETE', `/patients/${patientId}`, 403);
    }
    await request(admin, 'PATCH', `/patients/${patientId}`, 400, {
      firstName: ' ',
      lastName: 'Invalid',
    });

    await request(reception, 'GET', `/visits/${visitId}/history`, 200);
    await request(reception, 'POST', `/visits/${visitId}/status`, 403, {
      status: 'IN_PROGRESS',
    });
    for (const area of areas)
      await request(reception, 'GET', `/operations/${area}`, 403);
    await request(reception, 'POST', '/operations/invoices', 403, {
      visitId,
      description: 'Forbidden charge',
      amountCents: 100,
    });
    const careFixtures = {};
    for (const [department, details] of Object.entries({
      TRIAGE: { pulse: 76 },
      CLINICAL: { plan: 'Synthetic plan' },
      RECOVERY: { observation: 'Synthetic observation' },
      CATERING: { diet: 'Synthetic diet' },
    })) {
      careFixtures[department] = await request(
        admin,
        'POST',
        '/operations/care',
        201,
        {
          visitId,
          department,
          summary: 'Temporary permission check',
          details,
        },
      );
    }
    const stockPayload = {
      name: 'Synthetic verification stock',
      batch: randomUUID(),
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      quantity: 10,
      reorderLevel: 1,
    };
    const stock = await request(
      admin,
      'POST',
      '/operations/stock',
      201,
      stockPayload,
    );
    stockItemId = stock.id;
    const resultFixture = await request(
      admin,
      'POST',
      '/operations/labs',
      201,
      {
        visitId,
        testName: 'Synthetic finalized lab',
      },
    );
    await request(
      admin,
      'POST',
      `/operations/labs/${resultFixture.id}/result`,
      201,
      {
        result: 'Synthetic finalized result',
      },
    );
    const invoicePayload = {
      visitId,
      description: 'Synthetic charge',
      amountCents: 10000,
    };
    const invoice = await request(
      admin,
      'POST',
      '/operations/invoices',
      201,
      invoicePayload,
    );
    const payment = await request(
      admin,
      'POST',
      `/operations/invoices/${invoice.id}/payments`,
      201,
      {
        method: 'CASH',
        amountCents: 100,
        reference: randomUUID(),
      },
    );

    const expectedCare = expectedDepartments.map((department) => [
      careFixtures[department].id,
      department,
    ]);
    let nextStatus = 'IN_PROGRESS';
    for (const actor of clinicians) {
      const priorChecks = checks;
      const profile = await request(actor, 'GET', '/auth/me', 200);
      assert.equal(profile.role, actor.role);
      assert.deepEqual(
        profile.additionalRoles,
        [],
        `${actor.role} must have no additional roles`,
      );
      const unfilteredCare = await request(
        actor,
        'GET',
        '/operations/care',
        200,
      );
      assert.ok(
        unfilteredCare.every((note) =>
          expectedDepartments.includes(note.department),
        ),
      );
      const notes = await request(
        actor,
        'GET',
        `/operations/care?visitId=${visitId}`,
        200,
      );
      assert.deepEqual(
        notes.map((note) => [note.id, note.department]).sort(),
        [...expectedCare].sort(),
        `${actor.role} must receive the approved fixtures and previously created clinical notes`,
      );
      assert.ok(!notes.some((note) => note.id === careFixtures.CATERING.id));
      await request(
        actor,
        'GET',
        `/operations/care?visitId=${visitId}&department=CATERING`,
        403,
      );
      for (const area of [
        'invoices',
        'appointments',
        'expenses',
        'staff',
        'reports',
        'audit',
      ])
        await request(actor, 'GET', `/operations/${area}`, 403);

      const labs = await request(
        actor,
        'GET',
        `/operations/labs?visitId=${visitId}`,
        200,
      );
      assert.ok(
        labs.some(
          (lab) =>
            lab.id === resultFixture.id &&
            lab.result === 'Synthetic finalized result',
        ),
      );
      const availableStock = await request(
        actor,
        'GET',
        `/operations/stock?search=${stock.batch}`,
        200,
      );
      assert.ok(availableStock.some((item) => item.id === stockItemId));
      await request(actor, 'GET', '/operations/movements', 200);
      await request(actor, 'GET', '/operations/prescriptions', 200);
      const clinicalNote = await request(
        actor,
        'POST',
        '/operations/care',
        201,
        {
          visitId,
          department: 'CLINICAL',
          summary: 'Temporary clinical note',
          details: {},
        },
      );
      expectedCare.push([clinicalNote.id, 'CLINICAL']);
      await request(actor, 'POST', '/operations/labs', 201, {
        visitId,
        testName: 'Synthetic clinician order',
      });
      const prescription = await request(
        actor,
        'POST',
        '/operations/prescriptions',
        201,
        {
          visitId,
          stockItemId,
          quantity: 1,
          instructions: 'Synthetic prescription',
        },
      );
      const updatedVisit = await request(
        actor,
        'POST',
        `/visits/${visitId}/status`,
        201,
        {
          status: nextStatus,
        },
      );
      assert.equal(updatedVisit.status, nextStatus);
      nextStatus = nextStatus === 'IN_PROGRESS' ? 'WAITING' : 'IN_PROGRESS';

      // Simulate notes authored before a role change. Ownership alone must not
      // authorize amendments when the caller no longer has the department grant.
      await db.careEntry.updateMany({
        where: {
          id: { in: [careFixtures.TRIAGE.id, careFixtures.RECOVERY.id] },
        },
        data: { recordedBy: actor.id },
      });
      const before = await visitRecords(visitId, stockItemId);
      for (const [department, details] of Object.entries({
        TRIAGE: { pulse: 78 },
        RECOVERY: { observation: 'Synthetic correction' },
      })) {
        await request(actor, 'POST', '/operations/care', 403, {
          visitId,
          department,
          summary: 'Forbidden assessment',
          details,
        });
        // Care entries have no in-place edit route. This is the supported amendment route.
        await request(
          actor,
          'POST',
          `/workflows/care/${careFixtures[department].id}/amendments`,
          403,
          {
            text: 'Synthetic correction',
            reason: 'Verify role restriction',
          },
        );
      }
      await request(
        actor,
        'POST',
        `/operations/prescriptions/${prescription.id}/dispense`,
        403,
      );
      await request(actor, 'POST', '/operations/invoices', 403, invoicePayload);
      await request(
        actor,
        'POST',
        `/operations/invoices/${invoice.id}/payments`,
        403,
        {
          method: 'CASH',
          amountCents: 100,
          reference: randomUUID(),
        },
      );
      await request(
        actor,
        'POST',
        `/workflows/payments/${payment.id}/reverse`,
        403,
        {
          reason: 'Verify role restriction',
        },
      );
      await request(actor, 'POST', '/operations/stock', 403, {
        ...stockPayload,
        batch: randomUUID(),
      });
      assert.deepEqual(
        await visitRecords(visitId, stockItemId),
        before,
        `${actor.role} denied requests must leave the synthetic records unchanged`,
      );
      console.log(
        `${actor.role}: ${checks - priorChecks} HTTP checks passed, with exact care fixtures and no rejected database mutations.`,
      );
    }

    const archived = await request(
      clinicAdmin,
      'DELETE',
      `/patients/${patientId}`,
      200,
    );
    assert.equal(archived.deleted, false);
    assert.ok(
      (await db.patient.findUnique({ where: { id: patientId } })).archivedAt,
    );
    assert.equal(await db.visit.count({ where: { id: visitId } }), 1);
    const directory = await request(
      reception,
      'GET',
      '/patients?search=' + patient.patientNumber,
      200,
    );
    assert.equal(directory.total, 0);
    await request(reception, 'POST', '/visits', 400, {
      patientId,
      type: 'OUTPATIENT',
      reason: 'Archived check',
    });
    await request(reception, 'PATCH', `/patients/${patientId}`, 400, {
      firstName: 'Archived',
      lastName: 'Change',
    });
    const unusedPatient = await request(admin, 'POST', '/patients', 201, {
      firstName: 'Unused',
      lastName: 'Delete',
    });
    const removed = await request(
      admin,
      'DELETE',
      '/patients/' + unusedPatient.id,
      200,
    );
    assert.equal(removed.deleted, true);
    await request(admin, 'GET', '/patients/' + unusedPatient.id, 404);
    await request(
      clinicAdmin,
      'POST',
      `/operations/staff/${reception.id}/role`,
      403,
      { role: 'CLINIC_ADMIN' },
    );
    await request(admin, 'POST', `/operations/staff/${admin.id}/role`, 400, {
      role: 'RECEPTIONIST',
    });
    await request(
      admin,
      'POST',
      `/operations/staff/${reception.id}/role`,
      201,
      { role: 'CLINICIAN_3' },
    );
    // Reuse the original session: authorization must use the account's current database role.
    await request(reception, 'GET', '/operations/movements', 200);
    await request(reception, 'POST', '/patients', 403, {
      firstName: 'Forbidden',
      lastName: 'Write',
    });
    console.log(
      `${checks} live permission checks passed, including role changes on existing sessions.`,
    );
  } finally {
    const ids = users.map((user) => user.id);
    if (ids.length)
      await db.$transaction(async (tx) => {
        if (visitId) {
          await tx.recordAmendment.deleteMany({
            where: {
              OR: [{ careEntry: { visitId } }, { labOrder: { visitId } }],
            },
          });
          await tx.paymentReversal.deleteMany({
            where: { payment: { invoice: { visitId } } },
          });
          await tx.payment.deleteMany({ where: { invoice: { visitId } } });
          await tx.invoice.deleteMany({ where: { visitId } });
          await tx.prescription.deleteMany({ where: { visitId } });
          await tx.labOrder.deleteMany({ where: { visitId } });
          await tx.careEntry.deleteMany({ where: { visitId } });
          await tx.workflowEvent.deleteMany({ where: { visitId } });
          await tx.visit.delete({ where: { id: visitId } });
        }
        if (stockItemId) {
          await tx.stockMovement.deleteMany({ where: { stockItemId } });
          await tx.stockItem.delete({ where: { id: stockItemId } });
        }
        if (patientId) await tx.patient.delete({ where: { id: patientId } });
        await tx.auditLog.deleteMany({ where: { userId: { in: ids } } });
        await tx.user.deleteMany({ where: { id: { in: ids } } });
      });
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
