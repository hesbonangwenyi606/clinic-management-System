const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

module.exports = async function verifyReconciliation({
  admin,
  reception,
  base,
  api,
  request,
  patient,
  portal,
}) {
  await reception.waitForURL(base + '/dashboard');
  await reception.goto(base + '/patients');
  const registration = reception.locator('#register-patient');
  await registration
    .getByLabel('First name', { exact: true })
    .fill('Synthetic');
  await registration
    .getByLabel('Last name', { exact: true })
    .fill('Cashintake');
  await registration
    .locator('select[name=patientAction]')
    .selectOption('ROUTINE');
  await registration
    .getByRole('button', { name: 'Continue to Payment' })
    .click();
  const post = async (page, route, button, status = 201) => {
    const [response] = await Promise.all([
      page.waitForResponse(
        (item) =>
          item.url() === api + route && item.request().method() === 'POST',
      ),
      button.click(),
    ]);
    assert.equal(response.status(), status, route);
    return response.json();
  };
  const cashVisit = await post(
    reception,
    '/patients/unpaid-consultation',
    reception.getByRole('button', { name: 'Register without payment' }),
  );
  await reception
    .getByText(new RegExp('Visit ' + cashVisit.visitNumber + ' registered'))
    .first()
    .waitFor();
  await admin.goto(base + '/billing');
  await admin
    .getByRole('combobox', { name: 'Visit' })
    .fill(cashVisit.visitNumber);
  await admin
    .getByRole('option', { name: new RegExp(cashVisit.visitNumber) })
    .click();
  await admin
    .getByLabel('Charge description')
    .fill('Synthetic cash intake consultation');
  await admin.getByLabel('Amount (KES)', { exact: true }).fill('100');
  const cashInvoice = await post(
    admin,
    '/operations/invoices',
    admin.getByRole('button', { name: 'Save billing & payments' }),
  );
  await admin.locator(`a[href="#record-${cashInvoice.id}"]`).first().click();
  const invoiceCard = admin.locator('#record-' + cashInvoice.id);
  await invoiceCard.getByLabel('Payment (KES)').fill('100');
  await invoiceCard
    .getByLabel('Unique receipt reference')
    .fill('CASH-INTAKE-8A');
  await post(
    admin,
    `/operations/invoices/${cashInvoice.id}/payments`,
    invoiceCard.getByRole('button', { name: 'Record payment' }),
  );
  await invoiceCard.getByText(/Receipt CASH-INTAKE-8A/).waitFor();
  console.log(
    'PASS browser provider-independent intake, visit, invoice and cash receipt',
  );

  if (!process.env.CMS_TEST_DARAJA_FIXTURE_URL) return;
  const fixtureControl = new URL(
    '/synthetic-callback',
    process.env.CMS_TEST_DARAJA_FIXTURE_URL,
  );
  assert.equal(fixtureControl.hostname, '127.0.0.1');
  async function initiate(lastName, idNumber) {
    const attempt = await request(reception, '/mpesa/consultation', 201, {
      patient: {
        firstName: 'Synthetic',
        lastName,
        ...(idNumber ? { idNumber } : {}),
      },
      amount: 100,
      phone: '0712345678',
      operationId: randomUUID(),
    });
    const fixture = await fetch(fixtureControl).then((response) =>
      response.json(),
    );
    return { attempt, ...fixture };
  }
  async function deliver({ token, body }, status) {
    const response = await fetch(api + '/mpesa/callback/' + token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status);
  }

  const nationalId = '31415926';
  const conflict = await initiate('Reconciliationconflict', nationalId);
  // Create the collision after STK acceptance. The existing portal account owns this patient.
  const currentPatient = await request(admin, '/patients/' + patient.id, 200);
  await request(
    admin,
    '/patients/' + patient.id,
    200,
    {
      firstName: currentPatient.firstName,
      lastName: currentPatient.lastName,
      idNumber: nationalId,
    },
    'PATCH',
  );
  await deliver(conflict, 503);
  const attemptId = conflict.attempt.id;
  const conflictReceipt =
    conflict.body.Body.stkCallback.CallbackMetadata.Item.find(
      (item) => item.Name === 'MpesaReceiptNumber',
    ).Value;
  await request(reception, '/mpesa/reconciliation/' + attemptId, 403);
  await request(
    reception,
    '/mpesa/reconciliation/' + attemptId + '/associate-patient',
    403,
    {
      patientId: patient.id,
      reason: 'Unauthorized synthetic attempt.',
    },
  );
  assert.equal(
    await reception.getByText('M-Pesa reconciliation', { exact: true }).count(),
    0,
  );
  console.log('PASS browser receptionist cannot read or post reconciliation');

  await admin.goto(base + '/reports');
  await admin.getByText('M-Pesa reconciliation', { exact: true }).click();
  const detail = admin.getByRole('region', {
    name: 'Selected payment reconciliation',
  });
  async function open(id) {
    await admin.getByRole('button', { name: 'Load payment attempts' }).click();
    const attemptRow = admin
      .locator('li')
      .filter({ has: admin.getByText('Attempt ' + id, { exact: true }) });
    await attemptRow.getByRole('button', { name: 'Review payment' }).click();
    await detail.getByRole('heading', { name: 'Payment review' }).waitFor();
  }
  await open(attemptId);
  await detail.getByLabel('Patient number or name').fill(patient.patientNumber);
  await detail
    .getByRole('button', { name: 'Search patient directory' })
    .click();
  await detail
    .getByLabel('Patient for this consultation')
    .selectOption(patient.id);
  await detail
    .getByLabel('Patient association reason')
    .fill('Synthetic reviewer compared the identification record.');
  await detail.getByRole('checkbox', { name: /Open a consultation/ }).check();
  const associated = await post(
    admin,
    '/mpesa/reconciliation/' + attemptId + '/associate-patient',
    detail.getByRole('button', { name: 'Confirm patient and post payment' }),
  );
  assert.equal(associated.invoice.visit.patientId, patient.id);
  assert.equal(associated.status, 'CONFIRMED');
  await portal.reload();
  await portal
    .getByText('Receipt ' + conflictReceipt, { exact: false })
    .waitFor();
  assert.equal(
    await portal
      .getByText('Synthetic reviewer compared the identification record.', {
        exact: false,
      })
      .count(),
    0,
  );
  assert.equal(
    (await request(admin, '/patients?search=Reconciliationconflict', 200))
      .total,
    0,
  );
  console.log(
    'PASS browser existing-patient association posts to the correct portal without duplicate registration',
  );

  const incomplete = await initiate('Reconciliationevidence');
  const generated = structuredClone(incomplete.body.Body.stkCallback);
  incomplete.body.Body.stkCallback.CallbackMetadata.Item.find(
    (item) => item.Name === 'Amount',
  ).Value = 125;
  await deliver(incomplete, 503);
  await open(incomplete.attempt.id);
  await detail.getByText(/Callback amount differs/).waitFor();
  await detail.getByText(/Callback reported/).waitFor();
  await detail
    .getByLabel('Review finding')
    .fill('Synthetic amount mismatch held for official evidence.');
  await post(
    admin,
    '/mpesa/reconciliation/' + incomplete.attempt.id + '/findings',
    detail.getByRole('button', { name: 'Record review finding' }),
  );
  const recorded = await request(
    admin,
    '/mpesa/reconciliation/' + incomplete.attempt.id,
    200,
  );
  assert.equal(recorded.exceptionReceivedCents, 12500);
  assert.equal(recorded.invoice, null);
  console.log(
    'PASS browser mismatch review preserves observed amount without posting',
  );

  const evidenceReceipt = generated.CallbackMetadata.Item.find(
    (item) => item.Name === 'MpesaReceiptNumber',
  ).Value;
  await detail
    .getByText('Record reviewed provider evidence', { exact: true })
    .click();
  await detail
    .getByLabel('Statement or portal reference')
    .fill('Synthetic official statement line 23');
  await detail
    .getByLabel('Provider receipt', { exact: true })
    .fill(evidenceReceipt);
  await detail
    .getByLabel('Checkout identifier')
    .fill(generated.CheckoutRequestID);
  await detail.getByLabel('Received amount (KES)').fill('100');
  await detail
    .getByLabel('Transaction time (Nairobi)')
    .fill('2026-01-11T10:00');
  await detail
    .getByLabel('Evidence review reason')
    .fill('Compared synthetic official statement against checkout.');
  await detail
    .getByRole('checkbox', { name: /reviewed this transaction/ })
    .check();
  const saved = await post(
    admin,
    '/mpesa/reconciliation/evidence',
    detail.getByRole('button', { name: 'Save reviewed evidence' }),
  );
  await detail
    .getByLabel('Reviewed evidence to associate')
    .selectOption(saved.id);
  await detail
    .getByLabel('Evidence association reason')
    .fill('Official evidence identifies the correct checkout and amount.');
  await detail
    .getByRole('checkbox', { name: /confirmed this evidence/ })
    .check();
  const ready = await post(
    admin,
    '/mpesa/reconciliation/' + incomplete.attempt.id + '/apply-evidence',
    detail.getByRole('button', { name: 'Associate and verify evidence' }),
  );
  assert.equal(ready.status, 'VERIFIED_PENDING_POSTING');
  assert.equal(ready.invoice, null);
  // The endpoint throttles polling for fifteen seconds; leave margin for the
  // background worker's independent scheduler to claim and settle this row.
  await new Promise((resolve) => setTimeout(resolve, 17_000));
  const row = admin.locator('li').filter({
    has: admin.getByText('Attempt ' + incomplete.attempt.id, { exact: true }),
  });
  await post(
    admin,
    '/mpesa/reconciliation/' + incomplete.attempt.id,
    row.getByRole('button', { name: 'Verify or complete posting' }),
  );
  const deadline = Date.now() + 60_000;
  let done;
  do {
    done = await request(
      admin,
      '/mpesa/reconciliation/' + incomplete.attempt.id,
      201,
      undefined,
      'POST',
    );
    if (done.status === 'CONFIRMED') break;
    await delay(1000);
  } while (Date.now() < deadline);
  assert.equal(done.status, 'CONFIRMED');
  console.log(
    'PASS browser official evidence assessment and eligible reconciliation posting',
  );

  if (process.env.CMS_BACKGROUND_JOBS === 'true') {
    const closedTab = await reception.context().newPage();
    let attempt;
    try {
      await closedTab.goto(base + '/patients');
      const intake = closedTab.locator('#register-patient');
      await intake.getByLabel('First name', { exact: true }).fill('Synthetic');
      await intake
        .getByLabel('Last name', { exact: true })
        .fill('Backgroundsettlement');
      await intake
        .locator('select[name=patientAction]')
        .selectOption('ROUTINE');
      await intake.getByRole('button', { name: 'Continue to Payment' }).click();
      await closedTab.getByLabel('M-PESA Phone Number').fill('0712345678');
      attempt = await post(
        closedTab,
        '/mpesa/consultation',
        closedTab.getByRole('button', { name: /Send STK Push/ }),
      );
      assert.equal(attempt.status, 'PENDING');
    } finally {
      await closedTab.close();
    }

    const failedLookup = new URL(fixtureControl);
    failedLookup.searchParams.set('lookup', 'unavailable');
    const fixture = await fetch(failedLookup).then((response) =>
      response.json(),
    );
    await deliver(fixture, 503);
    failedLookup.searchParams.set('lookup', 'available');
    assert.equal((await fetch(failedLookup)).status, 200);
    const target = '/mpesa/reconciliation/' + attempt.id;
    let settled;
    const deadline = Date.now() + 90_000;
    do {
      settled = await request(admin, target, 200);
      if (settled.status === 'CONFIRMED') break;
      await delay(1000);
    } while (Date.now() < deadline);

    assert.equal(settled.status, 'CONFIRMED');
    const receipt = fixture.body.Body.stkCallback.CallbackMetadata.Item.find(
      (item) => item.Name === 'MpesaReceiptNumber',
    ).Value;
    const invoices = await request(admin, '/operations/invoices', 200);
    const invoice = invoices.find(({ id }) => id === settled.invoice.id);
    assert.equal(invoice.payments.length, 1);
    assert.equal(invoice.payments[0].reference, receipt);
    const patients = await request(
      admin,
      '/patients?search=Backgroundsettlement',
      200,
    );
    assert.equal(patients.total, 1);
    const audit = await request(
      admin,
      '/operations/audit-events?action=MPESA_PAYMENT_CONFIRMED&resourceId=' +
        settled.invoice.id,
      200,
    );
    assert.equal(audit.items.length, 1);
    assert.equal(audit.items[0].actorType, 'SYSTEM');
    console.log(
      'PASS M-Pesa worker posts one receipt after the consultation tab closes and the initial lookup fails',
    );
  }
};
