const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const access = require('./index.js');

const actions = [
  'patients.read',
  'patients.create',
  'patients.update',
  'patients.delete',
  'visits.read',
  'visits.create',
  'visits.update',
  'visits.delete',
  'visits.history',
  'visits.status',
  'care.read',
  'care.triage',
  'care.clinical',
  'care.recovery',
  'care.catering',
  'labs.read',
  'labs.create',
  'labs.result',
  'stock.read',
  'stock.create',
  'stock.adjust',
  'movements.read',
  'prescriptions.read',
  'prescriptions.create',
  'prescriptions.dispense',
  'invoices.read',
  'invoices.create',
  'invoices.payment',
  'appointments.read',
  'appointments.create',
  'appointments.update',
  'expenses.read',
  'expenses.create',
  'staff.read',
  'staff.create',
  'staff.update',
  'reports.read',
  'audit.read',
  'unknown',
  'constructor',
  '__proto__',
];
const statuses = [
  'REGISTERED',
  'WAITING',
  'IN_PROGRESS',
  'REFERRED',
  'ADMITTED',
  'UNDER_OBSERVATION',
  'COMPLETED',
  'DISCHARGED',
  'CANCELLED',
  'UNKNOWN',
];

const roles = [
  ...new Set([
    ...access.ADMIN_ROLES,
    ...access.STAFF_ROLES,
    'PATIENT',
    'UNKNOWN',
  ]),
];
const roleSets = [
  ...roles,
  [],
  ...roles.flatMap((role) => roles.map((other) => [role, other])),
];

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// Digests were captured from the pre-migration policy. Review matrix changes as policy changes.
test('role lists, exports and permission matrix match the baseline', () => {
  assert.equal(
    digest([
      Object.keys(access).sort(),
      access.ADMIN_ROLES,
      access.CLINICIAN_ROLES,
      access.STAFF_ROLES,
      actions.map((action) => access.rolesFor(action)),
      roleSets.map((role) =>
        actions.map((action) => access.canPerform(role, action)),
      ),
    ]),
    '9b6739148e4638e46ee1afed33dcd2d838951eccdfb9086c2f162d4875ef3a67',
  );
});

test('workspace menus, modules and department access match the baseline', () => {
  assert.equal(
    digest([
      access.STAFF_MENU_KEYS,
      access.WORKSPACE_DESTINATIONS,
      roleSets.map((role) => [
        access.modulesFor(role),
        access.staffMenusFor(role),
        access.staffMenusFor(role, null),
        access.staffMenusFor(role, []),
        ...access.STAFF_MENU_KEYS.map((key) => [
          access.canAccessModule(role, key),
          access.staffMenusFor(role, [key]),
        ]),
        access.careDepartmentsFor(role),
      ]),
    ]),
    'd0861b804d6f8ae1d0cf21f9c5e25de238f4ec2d4d39c38f75366afc7315aaad',
  );
});

test('charts require an assigned administrator or clinician role', () => {
  const chartRoles = [
    'SUPER_ADMIN',
    'CLINIC_ADMIN',
    'CLINICIAN_1',
    'CLINICIAN_2',
    'CLINICIAN_3',
  ];
  assert.deepEqual(access.rolesFor('visits.chart'), chartRoles);
  for (const assigned of roleSets) {
    const roles = Array.isArray(assigned) ? assigned : [assigned];
    assert.equal(
      access.canPerform(assigned, 'visits.chart'),
      roles.some((role) => chartRoles.includes(role)),
    );
  }
});

test('visit transitions match the baseline for individual and combined roles', () => {
  assert.equal(
    digest(
      roleSets.map((role) =>
        statuses.map((status) => access.visitTransitionsFor(role, status)),
      ),
    ),
    '662d88c42aa9ec63585319e3e2fd3a4cb2087d1667b84a57738369b9598a61b5',
  );
});

test('ESM named exports resolve to the same implementation as CommonJS', async () => {
  const esm = await import('./index.js');
  for (const [name, value] of Object.entries(access)) {
    assert.equal(esm[name], value, name);
  }
});
