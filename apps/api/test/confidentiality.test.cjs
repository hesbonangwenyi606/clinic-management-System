const assert = require('node:assert/strict');
const { test } = require('node:test');
const { PatientsService } = require('../dist/patients/patients.service');
const { VisitsService } = require('../dist/visits/visits.service');
const { WorkflowsService } = require('../dist/workflows/workflows.service');

const patientFields = [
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

function assertSelection(select, expected) {
  const enabled = Object.entries(select)
    .filter(([, value]) => value !== false)
    .map(([key]) => key);
  assert.deepEqual(enabled.sort(), [...expected].sort());
}

test('patient detail selects administrative fields and applies independent visit reason and billing gates', async () => {
  const findUnique = async ({ select }) => {
    assertSelection(select, [
      ...patientFields,
      'visits',
      ...(clinical ? ['medicalAlerts'] : []),
    ]);
    assertSelection(select.visits.select, [
      ...visitFields,
      'archivedAt',
      ...(clinical ? ['reason'] : []),
    ]);
    return { id: 'patient', visits: [{ id: 'visit' }] };
  };
  const service = new PatientsService({
    patient: { findUnique },
    payment: {
      findMany: async () => [
        { amountCents: 500, invoice: { visitId: 'visit' } },
      ],
    },
  });
  let clinical = false;
  const administrative = await service.get('patient');
  assert.deepEqual(administrative.visits, [{ id: 'visit' }]);
  clinical = true;
  const authorized = await service.get('patient', undefined, {
    payments: true,
    visitReason: true,
    medicalAlerts: true,
  });
  assert.deepEqual(authorized.visits, [{ id: 'visit', amountPaidCents: 500 }]);
});

test('patient mutations project administrative fields and preserve omitted clinical values', async () => {
  const created = { id: 'patient', firstName: 'Synthetic', phone: null };
  const tx = {
    patient: {
      create: async ({ select }) => {
        assertSelection(select, patientFields);
        return created;
      },
      findUnique: async () => ({ archivedAt: null }),
      update: async ({ data, select }) => {
        assert.deepEqual(data, { phone: '0700000000' });
        assertSelection(select, patientFields);
        return { ...created, phone: data.phone };
      },
    },
    auditLog: { create: async () => {} },
  };
  const service = new PatientsService({ $transaction: (work) => work(tx) });
  assert.equal(
    await service.create(
      { firstName: 'Synthetic', lastName: 'Example' },
      'reception',
    ),
    created,
  );
  assert.equal(
    (await service.update('patient', { phone: '0700000000' }, 'reception'))
      .phone,
    '0700000000',
  );
});

test('administrative visit queue selects identity and contact fields without clinical reason', async () => {
  const service = new VisitsService({
    visit: {
      findMany: async ({ select }) => {
        assertSelection(select, [...visitFields, 'patient']);
        assertSelection(select.patient.select, [
          'id',
          'patientNumber',
          'firstName',
          'lastName',
          'phone',
        ]);
        return [];
      },
    },
  });
  await service.list(undefined, ['RECEPTIONIST', 'LAB_TECHNICIAN']);
});

test('administrative visit history projects transition metadata and actor display name', async () => {
  const service = new VisitsService({
    visit: { findUnique: async () => ({ id: 'visit' }) },
    workflowEvent: {
      findMany: async ({ select }) => {
        assertSelection(select, [
          'id',
          'fromStatus',
          'toStatus',
          'changedAt',
          'changedBy',
        ]);
        assertSelection(select.changedBy.select, ['firstName', 'lastName']);
        return [];
      },
    },
  });
  await service.history('visit');
});

test('chart permission is enforced before entering the database transaction', async () => {
  const service = new WorkflowsService(
    {},
    {
      transaction: () =>
        assert.fail('Unauthorized chart reads must bypass the query'),
    },
  );
  await assert.rejects(
    async () =>
      service.chart('visit', {
        role: 'RECEPTIONIST',
        additionalRoles: ['LAB_TECHNICIAN'],
      }),
    { status: 403 },
  );
});
