'use strict';
// Checks the running local API with temporary accounts and removes only its own records.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
require('dotenv').config({ path: resolve(__dirname, '../../../.env') });
const { PrismaClient } = require('@prisma/client');
const { JwtService } = require('@nestjs/jwt');
const { hash } = require('bcryptjs');
const { verifyPassword } = require('../dist/auth/password-policy');
const { httpSignIn } = require('../test/http-sign-in.cjs');
const db = new PrismaClient();
const jwt = new JwtService({ secret: process.env.JWT_SECRET });
const base = `http://localhost:${process.env.CMS_API_PORT || 3001}/api/v1`;
const users = [];
let patientId, visitId, stockItemId, otherPatientId, bedId, attemptId;
let checks = 0;
async function request(actor, method, path, status, body, onResponse) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(actor.token ? { Cookie: `cms_session=${actor.token}` } : {}),
      Origin: process.env.CMS_WEB_ORIGIN,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  assert.equal(response.status, status, `${actor.role} ${method} ${path}`);
  onResponse?.(response);
  checks++;
  return result;
}

async function verifyPatientPrivacy({
  admin,
  reception,
  portalActor,
  patient,
  visit,
}) {
  const patientPath = `/privacy/patients/${patient.id}`;
  const requestsPath = patientPath + '/requests';
  const exportPath = patientPath + '/export';
  const other = await db.patient.findUniqueOrThrow({
    where: { id: otherPatientId },
    select: { firstName: true, patientNumber: true },
  });

  await request(reception, 'GET', exportPath, 403);
  await request(portalActor, 'GET', exportPath, 403);
  await request(
    portalActor,
    'GET',
    `/privacy/patients/${otherPatientId}/export`,
    403,
  );
  await request(reception, 'GET', requestsPath, 403);
  await request(reception, 'POST', requestsPath, 403, { category: 'COPY' });
  await request(admin, 'GET', exportPath + '?from=invalid', 400);
  assert.equal(
    await db.auditLog.count({
      where: { entityId: patient.id, action: 'PATIENT_DATA_EXPORT_GENERATED' },
    }),
    0,
  );

  const copy = await request(
    admin,
    'GET',
    exportPath,
    200,
    undefined,
    (response) => {
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.match(
        response.headers.get('content-type'),
        /^application\/json\b/,
      );
      assert.equal(
        response.headers.get('content-disposition'),
        'attachment; filename="patient-record.json"',
      );
    },
  );
  assert.equal(copy.patient.patientNumber, patient.patientNumber);
  assert.ok(
    copy.patient.visits.some(
      (entry) => entry.visitNumber === visit.visitNumber,
    ),
  );
  assertConfidential(copy, {
    keys: [
      'passwordHash',
      'mfaSecret',
      'careEntries',
      'tokenHash',
      'reconciliationIssue',
      'auditLog',
    ],
    markers: [
      other.firstName,
      other.patientNumber,
      'SYNTHETIC-CALLBACK-EVIDENCE',
    ],
  });
  assert.equal(
    await db.auditLog.count({
      where: {
        userId: admin.id,
        entityId: patient.id,
        action: 'PATIENT_DATA_EXPORT_GENERATED',
      },
    }),
    1,
  );

  const privacyRequest = await request(admin, 'POST', requestsPath, 201, {
    category: 'ERASURE',
  });
  assert.equal(privacyRequest.receivedById, admin.id);
  assert.equal(privacyRequest.status, 'RECEIVED');
  const reviewPath = `/privacy/requests/${privacyRequest.id}`;
  await request(reception, 'PATCH', reviewPath, 403, { status: 'IN_REVIEW' });
  await request(admin, 'PATCH', reviewPath, 400, {
    status: 'COMPLETED',
    resolutionSummary: 'Retention review completed.',
  });
  await request(admin, 'PATCH', reviewPath, 200, { status: 'IN_REVIEW' });
  const reviewed = await request(admin, 'PATCH', reviewPath, 200, {
    status: 'COMPLETED',
    identityVerified: true,
    resolutionSummary: 'Reviewed request and retained the clinical record.',
  });
  assert.equal(reviewed.reviewedById, admin.id);
  assert.equal(reviewed.status, 'COMPLETED');
  assert.ok(reviewed.completedAt && reviewed.identityVerifiedAt);
  await request(admin, 'PATCH', reviewPath, 409, { status: 'IN_REVIEW' });
  const own = await request(admin, 'GET', requestsPath, 200);
  assert.ok(own.items.some((item) => item.id === privacyRequest.id));
  const unrelated = await request(
    admin,
    'GET',
    `/privacy/patients/${otherPatientId}/requests`,
    200,
  );
  assert.ok(unrelated.items.every((item) => item.id !== privacyRequest.id));
  assert.equal(await db.visit.count({ where: { id: visit.id } }), 1);
}
// This expected matrix comes from the approved clinician policy, not the policy module.
const expectedDepartments = ['TRIAGE', 'CLINICAL', 'RECOVERY'];

async function verifyAuditAccess({
  admin,
  reception,
  portalActor,
  clinicians,
  visit,
}) {
  const auditPath = '/operations/audit-events';
  const original = await db.auditLog.findFirstOrThrow({
    where: {
      userId: clinicians[0].id,
      action: 'CHART_VIEWED',
      entityId: visit.id,
    },
  });
  const filter = new URLSearchParams({
    actorId: clinicians[0].id,
    action: 'CHART_VIEWED',
    resourceId: visit.id,
  });
  await request(reception, 'GET', `${auditPath}?${filter}`, 403);
  await request(portalActor, 'GET', auditPath + '/' + original.id, 403);
  await request(clinicians[0], 'GET', auditPath, 403);
  await request(admin, 'GET', auditPath + '?actorId=not-a-uuid', 400);
  const before = await db.auditLog.count({ where: { userId: admin.id } });
  const events = await request(admin, 'GET', `${auditPath}?${filter}`, 200);
  assert.ok(events.items.some((event) => event.id === original.id));
  const resource = auditPath + '/' + original.id;
  const event = await request(admin, 'GET', resource, 200);
  assert.equal(event.action, 'CHART_VIEWED');
  assert.equal(event.entityId, visit.id);
  assertConfidential(event, {
    keys: ['passwordHash', 'mfaSecret', 'careEntries', 'tokenHash', 'reason'],
    markers: [],
  });
  await request(admin, 'PATCH', resource, 404, { action: 'REPLACED' });
  await request(admin, 'DELETE', resource, 404);
  assert.equal(
    await db.auditLog.count({ where: { userId: admin.id } }),
    before,
  );
  assert.equal(
    await db.auditLog.count({
      where: { id: original.id, action: 'CHART_VIEWED' },
    }),
    1,
  );
}

async function verifyReadAuditFailure({
  admin,
  reception,
  portalActor,
  patient,
  visit,
}) {
  await db.$executeRaw`ALTER TABLE "AuditLog" ADD CONSTRAINT "VerifyConfidentialReadAuditFailure"
    CHECK ("action" NOT IN ('CHART_VIEWED', 'PORTAL_RECORD_VIEWED', 'PATIENT_DATA_EXPORT_GENERATED')) NOT VALID`;
  try {
    for (const [actor, path] of [
      [admin, `/workflows/chart/${visit.id}`],
      [portalActor, '/operations/portal'],
      [admin, `/privacy/patients/${patient.id}/export`],
    ]) {
      let correlationId;
      const body = await request(
        actor,
        'GET',
        path,
        500,
        undefined,
        (response) => {
          correlationId = response.headers.get('x-request-id');
          assert.equal(response.headers.get('cache-control'), 'no-store');
        },
      );
      assert.match(correlationId, /^[a-f0-9-]{36}$/);
      assert.deepEqual(body, {
        statusCode: 500,
        message: 'The request could not be completed.',
        correlationId,
      });
    }
    await request(reception, 'GET', '/patients', 200);
  } finally {
    await db.$executeRaw`ALTER TABLE "AuditLog" DROP CONSTRAINT "VerifyConfidentialReadAuditFailure"`;
  }
}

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

// Independent field and marker expectations protect both direct and nested JSON.
function assertConfidential(value, { keys, markers }, path = '$') {
  if (typeof value === 'string') {
    for (const marker of markers) {
      assert.ok(
        !value.includes(marker),
        `Restricted fixture value returned at ${path}`,
      );
    }
  } else if (value && typeof value === 'object') {
    for (const [key, next] of Object.entries(value)) {
      assert.ok(!keys.includes(key), `Unexpected field at ${path}.${key}`);
      assertConfidential(next, { keys, markers }, `${path}.${key}`);
    }
  }
}

function assertKeys(record, expected) {
  assert.deepEqual(Object.keys(record).sort(), [...expected].sort());
}

async function verifyConfidentiality({
  admin,
  clinicAdmin,
  reception,
  clinicians,
  patient,
  visit,
  careFixtures,
  resultFixture,
  passwordHash,
}) {
  const marker = (field) => `SYNTHETIC-PRIVATE-${field}-${randomUUID()}`;
  const allergy = marker('ALLERGY');
  const alert = marker('ALERT');
  const reason = marker('REASON');
  const discharge = marker('DISCHARGE');
  const amendment = marker('CARE-AMENDMENT');
  const unrelated = 'PrivacyFixtureUnrelated';
  const pending = marker('PENDING-LAB');
  const restrictions = {
    keys: [
      'allergies',
      'medicalAlerts',
      'reason',
      'note',
      'summary',
      'details',
      'diagnosis',
      'plan',
      'result',
      'instructions',
      'dischargeSummary',
      'amendments',
      'admission',
      'labOrders',
      'prescriptions',
      'careEntries',
      'portalAccount',
      'passwordHash',
    ],
    markers: [allergy, alert, reason, discharge, amendment, pending, unrelated],
  };
  await db.patient.update({
    where: { id: patient.id },
    data: { allergies: allergy, medicalAlerts: alert },
  });
  await db.visit.update({ where: { id: visit.id }, data: { reason } });
  const event = await db.workflowEvent.create({
    data: {
      visitId: visit.id,
      toStatus: 'DISCHARGED',
      note: discharge,
      changedById: admin.id,
    },
  });
  const bed = await db.bed.create({
    data: { ward: 'Synthetic', name: randomUUID() },
  });
  bedId = bed.id;
  const historicalTimestamp = new Date();
  const admission = await db.admission.create({
    data: {
      visitId: visit.id,
      bedId,
      clinicianId: clinicians[0].id,
      admittedAt: historicalTimestamp,
      dischargedAt: historicalTimestamp,
      dischargeSummary: discharge,
      events: {
        create: {
          action: 'DISCHARGED',
          details: discharge,
          recordedBy: admin.id,
        },
      },
    },
  });
  await db.recordAmendment.create({
    data: {
      careEntryId: careFixtures.CLINICAL.id,
      text: amendment,
      reason: amendment,
      recordedBy: admin.id,
    },
  });
  await db.labOrder.create({
    data: { visitId: visit.id, testName: pending, requestedBy: admin.id },
  });
  const other = await request(reception, 'POST', '/patients', 201, {
    firstName: unrelated,
    lastName: 'Synthetic',
    allergies: allergy,
    medicalAlerts: alert,
  });
  otherPatientId = other.id;
  assertConfidential(other, { ...restrictions, markers: [allergy, alert] });
  assert.equal(
    (await db.patient.findUniqueOrThrow({ where: { id: other.id } })).allergies,
    allergy,
  );

  const attempt = await db.mpesaAttempt.create({
    data: {
      createdById: admin.id,
      phone: '254700000000',
      amount: 100,
      pendingPatient: { firstName: unrelated },
      tokenHash: randomUUID(),
      callbackReceipt: 'SYNTHETIC-CALLBACK-EVIDENCE',
      status: 'FAILED',
    },
  });
  attemptId = attempt.id;
  const attemptPath = `/mpesa/consultation/${attempt.id}`;
  assert.deepEqual(await request(reception, 'GET', attemptPath, 200), {
    status: 'FAILED',
    message: null,
  });
  await request(clinicians[0], 'GET', attemptPath, 403);
  await request({ role: 'UNAUTHENTICATED' }, 'GET', attemptPath, 401);
  await request(reception, 'GET', '/mpesa/consultation/invalid', 400);
  await request(reception, 'GET', `/mpesa/consultation/${randomUUID()}`, 400);

  async function actor(role, data = {}) {
    const account = await db.user.create({
      data: {
        email: `confidentiality-${randomUUID()}@example.test`,
        passwordHash,
        firstName: 'Confidentiality',
        lastName: 'Check',
        role,
        ...data,
      },
    });
    users.push(account);
    return { role, token: jwt.sign({ sub: account.id }, { expiresIn: '5m' }) };
  }

  const directory = await request(
    reception,
    'GET',
    `/patients?search=${patient.patientNumber}`,
    200,
  );
  assertKeys(directory, ['items', 'page', 'pageSize', 'total']);
  const listed = directory.items.find((item) => item.id === patient.id);
  assert.ok(listed, 'Expected the synthetic patient in search results');
  assertKeys(listed, [
    'id',
    'patientNumber',
    'firstName',
    'lastName',
    'dateOfBirth',
    'age',
    'gender',
    'phone',
    'createdAt',
  ]);
  const detail = await request(
    reception,
    'GET',
    `/patients/${patient.id}`,
    200,
  );
  const patientAdministrationFields = [
    'id',
    'patientNumber',
    'firstName',
    'lastName',
    'idNumber',
    'dateOfBirth',
    'age',
    'gender',
    'phone',
    'email',
    'address',
    'emergencyContact',
    'nextOfKin',
    'patientAction',
    'createdAt',
    'updatedAt',
    'archivedAt',
  ];
  const visitFields = ['id', 'visitNumber', 'type', 'status', 'arrivedAt'];
  assertKeys(patient, patientAdministrationFields);
  assertKeys(visit, [...visitFields, 'patient']);
  assertKeys(visit.patient, ['patientNumber', 'firstName', 'lastName']);
  assertKeys(detail, [...patientAdministrationFields, 'visits']);
  assert.equal(detail.id, patient.id);
  const patientVisit = detail.visits.find((item) => item.id === visit.id);
  assert.ok(patientVisit);
  assertKeys(patientVisit, [...visitFields, 'archivedAt']);
  const update = await request(
    reception,
    'PATCH',
    `/patients/${patient.id}`,
    200,
    { phone: '0700000001' },
  );
  assertKeys(update, patientAdministrationFields);
  assert.equal(update.phone, '0700000001');
  const originalSafety = await db.patient.findUniqueOrThrow({
    where: { id: patient.id },
  });
  for (const fields of [
    { allergies: null },
    { medicalAlerts: 'Synthetic unwanted amendment' },
  ]) {
    await request(reception, 'PATCH', `/patients/${patient.id}`, 403, {
      ...fields,
      phone: '0700000002',
    });
  }
  assert.deepEqual(
    await db.patient.findUniqueOrThrow({ where: { id: patient.id } }),
    originalSafety,
  );
  const correction = await request(
    clinicAdmin,
    'PATCH',
    `/patients/${patient.id}`,
    200,
    {
      medicalAlerts: 'Synthetic authorized correction',
    },
  );
  assertKeys(correction, patientAdministrationFields);
  assert.equal(
    (await db.patient.findUniqueOrThrow({ where: { id: patient.id } }))
      .medicalAlerts,
    'Synthetic authorized correction',
  );
  await request(clinicAdmin, 'PATCH', `/patients/${patient.id}`, 200, {
    medicalAlerts: alert,
  });
  const stored = await db.patient.findUniqueOrThrow({
    where: { id: patient.id },
  });
  assert.equal(stored.allergies, allergy);
  assert.equal(stored.medicalAlerts, alert);
  const queue = await request(
    reception,
    'GET',
    `/visits?search=${visit.visitNumber}`,
    200,
  );
  const queued = queue.find((item) => item.id === visit.id);
  assert.ok(queued);
  assertKeys(queued, [...visitFields, 'patient']);
  assertKeys(queued.patient, [
    'id',
    'patientNumber',
    'firstName',
    'lastName',
    'phone',
  ]);
  const history = await request(
    reception,
    'GET',
    `/visits/${visit.id}/history`,
    200,
  );
  const dischargeTransition = history.find((item) => item.id === event.id);
  assert.equal(dischargeTransition.toStatus, 'DISCHARGED');
  assertKeys(dischargeTransition, [
    'id',
    'fromStatus',
    'toStatus',
    'changedAt',
    'changedBy',
  ]);
  assertKeys(dischargeTransition.changedBy, ['firstName', 'lastName']);
  const dashboard = await request(
    reception,
    'GET',
    '/operations/dashboard',
    200,
  );
  for (const value of [
    patient,
    visit,
    directory,
    detail,
    update,
    queue,
    history,
    dashboard,
  ]) {
    assertConfidential(value, restrictions);
  }
  await request(reception, 'GET', `/workflows/chart/${visit.id}`, 403);
  for (const path of [
    '/patients',
    `/patients/${patient.id}`,
    '/visits',
    `/workflows/chart/${visit.id}`,
    '/operations/portal',
  ]) {
    await request({ role: 'UNAUTHENTICATED' }, 'GET', path, 401);
  }

  const chartReaders = [admin, clinicAdmin, ...clinicians];
  for (const reader of chartReaders) {
    const chart = await request(
      reader,
      'GET',
      `/workflows/chart/${visit.id}`,
      200,
    );
    assert.equal(chart.patient.allergies, allergy);
    assert.equal(chart.patient.medicalAlerts, alert);
    assert.equal(chart.reason, reason);
    assert.equal(chart.admission.dischargeSummary, discharge);
    assert.ok(
      chart.admission.events.some((item) => item.details === discharge),
    );
    assert.ok(chart.labOrders.some((lab) => lab.id === resultFixture.id));
    assert.ok(
      chart.careEntries.some(
        (entry) =>
          entry.id === careFixtures.CLINICAL.id &&
          entry.amendments.some((item) => item.text === amendment),
      ),
    );
    if (clinicians.includes(reader)) {
      assert.ok(
        chart.careEntries.every((entry) =>
          expectedDepartments.includes(entry.department),
        ),
      );
    }
  }

  for (const [path, action, marker] of [
    [`/visits?search=${visit.visitNumber}`, 'VISIT_SUMMARY_VIEWED', reason],
    [`/visits/${visit.id}/history`, 'VISIT_HISTORY_VIEWED', discharge],
  ]) {
    const payload = await request(admin, 'GET', path, 200);
    assert.equal(JSON.stringify(payload).includes(marker), true);
    const event = await db.auditLog.findFirstOrThrow({
      where: { userId: admin.id, action, entityId: visit.id },
    });
    assert.equal(event.patientId, patient.id);
    assert.equal(JSON.stringify(event).includes(marker), false);
  }

  const clinicalAdmissions = await request(
    admin,
    'GET',
    '/workflows/admissions?status=DISCHARGED',
    200,
  );
  const clinicalAdmission = clinicalAdmissions.find(
    (row) => row.id === admission.id,
  );
  assert.equal(clinicalAdmission.dischargeSummary, discharge);
  assert.ok(
    clinicalAdmission.events.some((item) => item.details === discharge),
  );

  const admissionAudit = await db.auditLog.findFirstOrThrow({
    where: { action: 'ADMISSION_VIEWED', entityId: admission.id },
  });
  assert.equal(admissionAudit.userId, admin.id);
  assert.equal(admissionAudit.patientId, patient.id);
  assert.equal(admissionAudit.actorType, 'EMPLOYEE');
  assert.equal(JSON.stringify(admissionAudit).includes(discharge), false);

  const departmentCases = [
    ['ATTENDANT', '/operations/care?department=TRIAGE', 'TRIAGE'],
    ['RECOVERY_NURSE', '/operations/care?department=RECOVERY', 'RECOVERY'],
    ['CATERING_STAFF', '/operations/care?department=CATERING', 'CATERING'],
    ['LAB_TECHNICIAN', '/operations/labs', null],
    ['PHARMACIST', '/operations/prescriptions', null],
    ['PROCUREMENT_OFFICER', '/operations/stock', null],
    ['CASHIER', '/operations/invoices', null],
    ['ACCOUNTANT', '/operations/invoices', null],
  ];
  for (const [role, path, department] of departmentCases) {
    const staff = await actor(role);
    const rows = await request(staff, 'GET', path, 200);
    assert.ok(Array.isArray(rows) && rows.length > 0);
    if (department) {
      assert.ok(rows.some((row) => row.id === careFixtures[department].id));
      assert.ok(rows.every((row) => row.department === department));
    }
    assertConfidential(rows, {
      keys: ['allergies', 'medicalAlerts', 'dischargeSummary', 'passwordHash'],
      markers: [allergy, alert, reason, discharge, amendment, unrelated],
    });
    await request(staff, 'GET', `/workflows/chart/${visit.id}`, 403);
    if (role === 'RECOVERY_NURSE') {
      const admissions = await request(
        staff,
        'GET',
        '/workflows/admissions?status=DISCHARGED',
        200,
      );
      assert.ok(admissions.some((row) => row.id === admission.id));
      assertConfidential(admissions, restrictions);
      assert.equal(
        await db.auditLog.count({
          where: { action: 'ADMISSION_VIEWED', entityId: admission.id },
        }),
        1,
      );
    }
  }

  const combined = await actor('RECEPTIONIST', {
    additionalRoles: ['LAB_TECHNICIAN'],
  });
  const combinedPatient = await request(
    combined,
    'GET',
    `/patients/${patient.id}`,
    200,
  );
  assertConfidential(combinedPatient, restrictions);
  const combinedLabs = await request(
    combined,
    'GET',
    `/operations/labs?visitId=${visit.id}`,
    200,
  );
  assert.ok(combinedLabs.some((lab) => lab.id === resultFixture.id));
  await request(combined, 'GET', `/workflows/chart/${visit.id}`, 403);

  const combinedClinician = await actor('RECEPTIONIST', {
    additionalRoles: ['CLINICIAN_2'],
  });
  const combinedChart = await request(
    combinedClinician,
    'GET',
    `/workflows/chart/${visit.id}`,
    200,
  );
  assert.equal(combinedChart.patient.allergies, allergy);
  assert.ok(
    combinedChart.careEntries.every((entry) =>
      expectedDepartments.includes(entry.department),
    ),
  );
  await request(combinedClinician, 'GET', '/operations/invoices', 403);

  const portalActor = await actor('PATIENT', { patientId: patient.id });
  const portal = await request(portalActor, 'GET', '/operations/portal', 200);
  assertKeys(portal, [
    'patientNumber',
    'firstName',
    'lastName',
    'allergies',
    'medicalAlerts',
    'appointments',
    'visits',
    'nextAppointment',
  ]);
  assert.equal(portal.patientNumber, patient.patientNumber);
  const ownedVisit = portal.visits.find((item) => item.id === visit.id);
  assert.ok(ownedVisit);
  assert.ok(ownedVisit.labOrders.some((lab) => lab.id === resultFixture.id));
  assertConfidential(portal, {
    keys: [
      'careEntries',
      'dischargeSummary',
      'auditLog',
      'recordedBy',
      'passwordHash',
      'orderedBy',
    ],
    markers: [unrelated, discharge, amendment, pending],
  });
  await request(portalActor, 'GET', `/patients/${other.id}`, 403);
  return portalActor;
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
    const password = randomUUID();
    const passwordHash = await hash(password, 4);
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
        token: ['SUPER_ADMIN', 'CLINIC_ADMIN'].includes(role)
          ? (
              await httpSignIn(
                base,
                process.env.CMS_WEB_ORIGIN,
                user.email,
                password,
              )
            ).split('=')[1]
          : jwt.sign({ sub: user.id }, { expiresIn: '5m' }),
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
      await verifyPassword(employeePassword, savedEmployee.passwordHash),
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
    assert.equal(
      (await db.user.findUniqueOrThrow({ where: { id: employee.id } }))
        .pendingEmail,
      newEmail,
    );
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
        body: JSON.stringify({ email: employee.email, password }),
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

    const baselineChecksBeforeConfidentiality = checks;
    const portalActor = await verifyConfidentiality({
      admin,
      clinicAdmin,
      reception,
      clinicians,
      patient,
      visit,
      careFixtures,
      resultFixture,
      passwordHash,
    });
    const confidentialityChecks = checks - baselineChecksBeforeConfidentiality;
    const beforePrivacyChecks = checks;
    await verifyAuditAccess({
      admin,
      reception,
      portalActor,
      clinicians,
      visit,
    });
    await verifyPatientPrivacy({
      admin,
      reception,
      portalActor,
      patient,
      visit,
    });
    await verifyReadAuditFailure({
      admin,
      reception,
      portalActor,
      patient,
      visit,
    });
    const privacyChecks = checks - beforePrivacyChecks;

    const archived = await request(
      clinicAdmin,
      'DELETE',
      `/patients/${patientId}`,
      200,
    );
    assert.equal(archived.deleted, false);
    await request(portalActor, 'GET', '/operations/portal', 401);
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
    const worklist = await request(admin, 'GET', '/mpesa/reconciliation', 200);
    assert.ok(Array.isArray(worklist));
    const reconciliationPath = '/mpesa/reconciliation/' + randomUUID();
    await request(reception, 'GET', '/mpesa/reconciliation', 403);
    await request(reception, 'POST', reconciliationPath, 403);
    await request(clinicians[0], 'GET', '/mpesa/reconciliation', 403);
    await request(clinicAdmin, 'GET', '/mpesa/reconciliation', 200);
    await request(clinicAdmin, 'POST', reconciliationPath, 400);
    await request(reception, 'GET', reconciliationPath, 403);
    for (const action of ['apply-evidence', 'associate-patient', 'findings']) {
      await request(
        reception,
        'POST',
        reconciliationPath + '/' + action,
        403,
        {},
      );
    }
    await request(reception, 'GET', '/mpesa/reconciliation/evidence', 403);
    await request(reception, 'POST', '/mpesa/reconciliation/evidence', 403, {});
    await request(
      reception,
      'GET',
      '/patients/reconciliation-directory?search=Synthetic',
      403,
    );
    const eligiblePatient = await db.patient.findUniqueOrThrow({
      where: { id: otherPatientId },
    });
    const reconciliationDirectory = await request(
      clinicAdmin,
      'GET',
      '/patients/reconciliation-directory?search=' +
        eligiblePatient.patientNumber,
      200,
    );
    assert.ok(
      reconciliationDirectory.items.some(
        (entry) => entry.id === eligiblePatient.id,
      ),
    );
    for (const entry of reconciliationDirectory.items) {
      assert.deepEqual(Object.keys(entry).sort(), [
        'dateOfBirth',
        'firstName',
        'id',
        'lastName',
        'patientNumber',
      ]);
    }

    console.log(
      `${checks} live permission checks passed (${checks - privacyChecks - confidentialityChecks - 1} baseline, ${confidentialityChecks + 1} confidentiality, ${privacyChecks} Phase 9 audit and privacy), including role changes on existing sessions.`,
    );
  } finally {
    const ids = users.map((user) => user.id);
    if (ids.length)
      await db.$transaction(async (tx) => {
        if (visitId) {
          await tx.admissionEvent.deleteMany({
            where: { admission: { visitId } },
          });
          await tx.admission.deleteMany({ where: { visitId } });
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
          await tx.stockMovement.deleteMany({
            where: { prescription: { visitId } },
          });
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
        if (attemptId)
          await tx.mpesaAttempt.delete({ where: { id: attemptId } });
        if (bedId) await tx.bed.delete({ where: { id: bedId } });
        await tx.privacyRequest.deleteMany({
          where: { receivedById: { in: ids } },
        });
        await tx.auditLog.deleteMany({ where: { userId: { in: ids } } });
        await tx.user.deleteMany({ where: { id: { in: ids } } });
        await tx.patient.deleteMany({
          where: { id: { in: [patientId, otherPatientId].filter(Boolean) } },
        });
      });
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
