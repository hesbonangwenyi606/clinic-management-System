const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');

module.exports = async function verifyAuditPrivacyBrowser({
  admin,
  reception,
  portal,
  base,
  api,
  request,
  patient,
  other,
  clinical,
  financial,
}) {
  await reception.goto(base + '/dashboard');
  const menu = reception.getByRole('navigation', { name: 'Main navigation' });
  await menu.waitFor();
  assert.equal(await menu.getByRole('link', { name: /audit/i }).count(), 0);
  await reception.goto(base + '/audit');
  await reception
    .getByRole('heading', { name: 'Work area unavailable' })
    .waitFor();
  await request(reception, '/operations/audit', 403);
  await request(reception, '/operations/audit-events', 403);
  await request(reception, `/privacy/patients/${patient.id}/export`, 403);
  await request(portal, `/privacy/patients/${patient.id}/export`, 403);
  console.log(
    'PASS browser audit and staff-assisted export denied to reception and patients',
  );

  await admin.goto(base + '/patients');
  await admin
    .getByRole('searchbox', { name: 'Search patients' })
    .fill(patient.patientNumber);
  await admin
    .locator('.patient-row')
    .filter({ hasText: 'Synthetic BrowserUpdated' })
    .getByRole('button', { name: 'View record' })
    .click();
  await admin
    .getByRole('dialog', { name: 'Patient record' })
    .getByRole('button', { name: 'Edit patient' })
    .click();
  const patientDialog = admin.getByRole('dialog', { name: 'Edit patient' });
  await patientDialog
    .getByLabel('Last name', { exact: true })
    .fill('AuditUpdated');
  const [updated] = await Promise.all([
    admin.waitForResponse(
      (response) =>
        response.url() === api + '/patients/' + patient.id &&
        response.request().method() === 'PATCH',
    ),
    patientDialog.getByRole('button', { name: 'Save patient' }).click(),
  ]);
  assert.equal(updated.status(), 200);
  await patientDialog.waitFor({ state: 'hidden' });

  await admin.goto(base + '/audit');
  const audit = admin.getByRole('region', {
    name: 'Audit events',
    exact: true,
  });
  const detail = audit.getByRole('region', { name: 'Audit event detail' });
  const [secondPage] = await Promise.all([
    admin.waitForResponse((response) => {
      const target = new URL(response.url());
      return (
        target.pathname.endsWith('/operations/audit-events') &&
        target.searchParams.has('cursor')
      );
    }),
    audit.getByRole('button', { name: 'Next page' }).click(),
  ]);
  assert.equal(secondPage.status(), 200);
  const page = await secondPage.json();
  assert.ok(page.items.length > 0 && page.items.length <= 50);
  async function inspectEvent(action, resource, actorId = '') {
    await audit.getByLabel('Action', { exact: true }).fill(action);
    await audit.getByLabel('Resource ID').fill(resource);
    await audit.getByLabel('Actor ID').fill(actorId);
    const [filtered] = await Promise.all([
      admin.waitForResponse((response) => {
        const target = new URL(response.url());
        return (
          target.pathname.endsWith('/operations/audit-events') &&
          target.searchParams.get('action') === action &&
          target.searchParams.get('resourceId') === resource
        );
      }),
      audit.getByRole('button', { name: 'Search audit events' }).click(),
    ]);
    assert.equal(filtered.status(), 200);
    const events = (await filtered.json()).items;
    assert.ok(
      events.length &&
        events.every(
          (item) => item.action === action && item.entityId === resource,
        ),
    );
    await audit
      .getByRole('button', { name: new RegExp('^' + action + ' ·') })
      .first()
      .click();
    await detail.getByRole('heading', { name: action, exact: true }).waitFor();
    assert.ok((await detail.innerText()).includes(resource));
    await detail.getByText('Recorded at', { exact: true }).waitFor();
    return events[0];
  }
  const mutation = await inspectEvent('PATIENT_UPDATED', patient.id);
  assert.equal(mutation.actorType, 'EMPLOYEE');
  assert.equal(mutation.correlationId, updated.headers()['x-request-id']);
  await detail.getByText('Request ID', { exact: true }).waitFor();
  console.log(
    'PASS browser audit event filtering, pagination and administrative attribution',
  );

  await inspectEvent('CHART_VIEWED', clinical.visitId, clinical.actorId);
  const care = await inspectEvent(
    'CARE_RECORDED',
    clinical.careEntryId,
    clinical.actorId,
  );
  const auditContent = JSON.stringify(care) + (await detail.innerText());
  assert.ok(!auditContent.includes('Synthetic clinical note'));
  assert.ok(!auditContent.includes('Synthetic observation'));
  console.log(
    'PASS browser clinician access and mutation audited without copying clinical content',
  );

  const payment = await inspectEvent('PAYMENT_RECORDED', financial.paymentId);
  assert.equal(payment.actorType, 'EMPLOYEE');
  console.log(
    'PASS browser financial posting has employee audit attribution and preserved receipt',
  );

  await admin.getByRole('heading', { name: 'Patient data requests' }).waitFor();
  await admin.getByLabel('Patient number or name').fill(patient.patientNumber);
  await admin.getByRole('button', { name: 'Search patients' }).click();
  await admin
    .getByRole('button', { name: new RegExp(patient.patientNumber) })
    .click();

  const requestsPath = `/privacy/patients/${patient.id}/requests`;
  await admin.getByLabel('Request category').selectOption('COPY');
  const [registered] = await Promise.all([
    admin.waitForResponse(
      (r) => r.url() === api + requestsPath && r.request().method() === 'POST',
    ),
    admin.getByRole('button', { name: 'Register request' }).click(),
  ]);
  assert.equal(registered.status(), 201);
  const entry = await registered.json();
  const requestDetail = admin
    .locator('details')
    .filter({ hasText: /COPY.*RECEIVED/ });
  await requestDetail.locator('summary').click();
  await requestDetail.getByLabel('Review status').selectOption('COMPLETED');
  await requestDetail.getByLabel('Identity verified').check();
  await requestDetail
    .getByLabel('Resolution summary')
    .fill('Clinic reviewer verified identity and recorded a review copy.');
  const [reviewed] = await Promise.all([
    admin.waitForResponse(
      (r) =>
        r.url() === api + '/privacy/requests/' + entry.id &&
        r.request().method() === 'PATCH',
    ),
    requestDetail.getByRole('button', { name: 'Save request review' }).click(),
  ]);
  assert.equal(reviewed.status(), 200);
  const completed = await reviewed.json();
  assert.equal(completed.status, 'COMPLETED');
  assert.ok(completed.reviewedById && completed.identityVerifiedAt);
  console.log(
    'PASS browser registered and reviewed a patient data request with attribution',
  );

  await admin.getByText('Prepare patient data copy', { exact: true }).click();
  const [download] = await Promise.all([
    admin.waitForEvent('download'),
    admin.getByRole('button', { name: 'Download review copy' }).click(),
  ]);
  assert.equal(download.suggestedFilename(), 'patient-record.json');
  const exported = await readFile(await download.path(), 'utf8');
  const copy = JSON.parse(exported);
  assert.equal(copy.patient.patientNumber, patient.patientNumber);
  assert.ok(copy.patient.visits.length > 0);
  assert.ok(!exported.includes(other.patientNumber));
  for (const key of [
    'mfaSecret',
    'passwordHash',
    'reconciliationIssue',
    'auditLog',
  ]) {
    assert.ok(!exported.includes(`"${key}"`), `Unexpected export field ${key}`);
  }
  await download.delete();
  const release = await inspectEvent(
    'PATIENT_DATA_EXPORT_GENERATED',
    patient.id,
  );
  assert.equal(release.actorType, 'EMPLOYEE');
  console.log(
    'PASS browser patient export download contains only selected patient records',
  );
};
