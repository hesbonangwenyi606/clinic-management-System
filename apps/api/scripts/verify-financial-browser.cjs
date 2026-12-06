const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');

module.exports = async function verifyFinancial({
  admin,
  base,
  api,
  request,
  patient,
  portal,
}) {
  const marker = randomUUID().slice(0, 8);
  const visit = await request(admin, '/visits', 201, {
    patientId: patient.id,
    type: 'OUTPATIENT',
    reason: 'Synthetic billing prerequisite',
  });
  const post = async (route, button) => {
    const [response] = await Promise.all([
      admin.waitForResponse(
        (r) => r.url() === api + route && r.request().method() === 'POST',
      ),
      button.click(),
    ]);
    assert.equal(response.status(), 201, route);
    return response.json();
  };

  await admin.goto(base + '/billing');
  await admin.getByRole('combobox', { name: 'Visit' }).fill(visit.visitNumber);
  await admin
    .getByRole('option', { name: new RegExp(visit.visitNumber) })
    .click();
  await admin
    .getByLabel('Charge description')
    .fill('Synthetic consultation ' + marker);
  await admin.getByLabel('Amount (KES)', { exact: true }).fill('120.25');
  const invoice = await post(
    '/operations/invoices',
    admin.getByRole('button', { name: 'Save billing & payments' }),
  );
  assert.equal(invoice.amountCents, 12025);
  await admin.locator(`a[href="#record-${invoice.id}"]`).first().click();
  const row = admin.locator(`#record-${invoice.id}`);
  const add = async (amount, reference) => {
    await row.getByLabel('Payment (KES)').fill(amount);
    await row.getByLabel('Unique receipt reference').fill(reference);
    return post(
      `/operations/invoices/${invoice.id}/payments`,
      row.getByRole('button', { name: 'Record payment' }),
    );
  };
  const partial = await add('20.24', 'CASH-PART-' + marker);
  await row.getByText(/Receipt CASH-PART-/).waitFor();
  assert.equal(partial.amountCents, 2024);
  const rest = await add('100.01', 'CASH-FULL-' + marker);
  await row.getByText(/Receipt CASH-FULL-/).waitFor();
  await row
    .getByRole('button', { name: 'Record payment' })
    .waitFor({ state: 'hidden' });
  console.log(
    'PASS browser invoice, partial and full cash posting, and receipt display',
  );

  const correction = row
    .getByText(/Receipt CASH-FULL-/)
    .locator('..')
    .locator('details');
  await correction.locator('summary').click();
  await correction
    .getByLabel('Reason')
    .fill('Synthetic correction for reporting');
  await post(
    `/workflows/payments/${rest.id}/reverse`,
    correction.getByRole('button', { name: 'Confirm reversal' }),
  );
  await row.getByText(/Reversed: Synthetic correction/).waitFor();
  await row.getByRole('button', { name: 'Record payment' }).waitFor();
  console.log('PASS browser internal correction and reopened invoice balance');

  await portal.reload();
  await portal
    .getByText(`Receipt CASH-FULL-${marker}`, { exact: false })
    .waitFor();
  await portal
    .getByText('Payment record corrected', { exact: false })
    .waitFor();
  const ownData = await request(portal, '/operations/portal', 200);
  const ownInvoice = ownData.visits
    .flatMap((entry) => entry.invoices)
    .find((entry) => entry.id === invoice.id);
  assert.equal(ownInvoice.payments.length, 2);
  const ownCorrection = ownInvoice.payments.find(
    (payment) => payment.reference === 'CASH-FULL-' + marker,
  );
  assert.equal(ownCorrection.amountCents, 10001);
  assert.ok(ownCorrection.reversal.createdAt);
  assert.equal(ownCorrection.reversal.reason, undefined);
  assert.equal(
    await portal.getByText('Synthetic correction for reporting').count(),
    0,
  );
  console.log(
    'PASS patient browser retains corrected receipt without internal reason',
  );

  await admin.goto(base + '/accounting');
  await admin
    .getByLabel('Expense description')
    .fill('Synthetic supplies ' + marker);
  await admin.getByLabel('Category').selectOption('SUPPLIES');
  await admin.getByLabel('Amount (KES)').fill('12.05');
  await admin.getByLabel('Unique expense reference').fill('EXP-' + marker);
  await admin.getByLabel('Incurred date').fill('2020-02-01');
  const expense = await post(
    '/operations/expenses',
    admin.getByRole('button', { name: 'Save expenses' }),
  );
  assert.equal(expense.amountCents, 1205);
  assert.equal(expense.incurredAt, '2020-01-31T21:00:00.000Z');
  console.log('PASS browser expense creation in Nairobi reporting timezone');

  await admin.goto(base + '/reports');
  await admin
    .getByText('Internal payment corrections', { exact: true })
    .waitFor();
  const [download] = await Promise.all([
    admin.waitForEvent('download'),
    admin.getByRole('button', { name: 'Download CSV' }).click(),
  ]);
  const csv = await readFile(await download.path(), 'utf8');
  assert.match(csv, /Internal payment corrections KES/);
  assert.match(csv, /Net recorded collections KES/);
  await admin.getByText('M-Pesa reconciliation', { exact: true }).click();
  await admin.getByRole('button', { name: 'Load payment attempts' }).click();
  await admin.getByText('No attempts matched.').waitFor();
  console.log('PASS browser report CSV and authorized reconciliation worklist');
  return { paymentId: rest.id };
};
