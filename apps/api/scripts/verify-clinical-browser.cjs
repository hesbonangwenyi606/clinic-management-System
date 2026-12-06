// Shares the disposable target and synthetic account setup of verify-auth-browser.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

module.exports = async function verifyClinicalBrowser({
  admin,
  base,
  api,
  request,
  invite,
  mail,
  patient,
  visit,
}) {
  assert.equal(process.env.CMS_TEST_DATABASE, 'true');
  assert.match(new URL(process.env.DATABASE_URL).pathname, /_test$/);

  async function open(page, path) {
    page.setDefaultTimeout(12000);
    await page.bringToFront();
    await page.goto(base + path, { waitUntil: 'domcontentloaded' });
    await page.getByRole('navigation', { name: 'Main navigation' }).waitFor();
  }

  async function save(page, path, action) {
    await action.waitFor({ timeout: 7000 });
    const [result] = await Promise.all([
      page.waitForResponse(
        (r) => r.url() === api + path && r.request().method() === 'POST',
        { timeout: 8000 },
      ),
      action.click({ timeout: 5000 }),
    ]).catch(async (error) => {
      const diagnostics = await page.evaluate(() => ({
        path: location.pathname,
        headings: [...document.querySelectorAll('h1')].map(
          (heading) => heading.textContent,
        ),
        forms: [...document.querySelectorAll('form.module-form')].map((form) =>
          [...form.querySelectorAll(':invalid')].map(
            (field) => field.name || field.getAttribute('id'),
          ),
        ),
        alerts: [...document.querySelectorAll('[role=alert]')].map(
          (alert) => alert.textContent,
        ),
      }));
      throw new Error(
        `No confirmed submission for ${path}. ${JSON.stringify(diagnostics)}`,
        { cause: error },
      );
    });
    assert.ok(
      result.ok(),
      path +
        ' returned ' +
        result.status() +
        (result.ok() ? '' : ' ' + (await result.text())),
    );
    return result.json();
  }

  async function pick(form, label, value) {
    const input = form.getByRole('combobox', { name: label, exact: true });
    try {
      await input.fill(value, { timeout: 8000 });
    } catch (error) {
      const geometry = await input.evaluate(
        (element) => {
          const result = [];
          for (let node = element; node; node = node.parentElement) {
            const style = getComputedStyle(node);
            const { width, height } = node.getBoundingClientRect();
            result.push([
              node.tagName,
              node.className,
              style.display,
              style.visibility,
              width,
              height,
            ]);
          }
          return result;
        },
        null,
        { timeout: 2000 },
      );
      throw new Error(JSON.stringify(geometry), { cause: error });
    }
    const option = form.getByRole('option', { name: new RegExp(value) });
    await option.waitFor();
    await input.press('ArrowDown');
    const activeId = await input.getAttribute('aria-activedescendant');
    if (activeId && (await option.getAttribute('id')) === activeId) {
      await input.press('Enter');
    } else {
      await option.click();
    }
  }

  const form = (page) => page.locator('form.module-form');
  const row = (page, id) => page.locator('#record-' + id);
  const responsive = [];
  for (const path of [
    '/dashboard',
    '/patients',
    '/laboratory',
    '/pharmacy',
    '/admissions',
    '/billing',
  ]) {
    await open(admin, path);
    await admin.locator('#clinic-main-content').waitFor();
    const widths = [];
    for (const width of [375, 768, 1024, 1440, 1920]) {
      await admin.setViewportSize({ width, height: 900 });
      widths.push(
        await admin.evaluate(() =>
          Math.max(0, document.documentElement.scrollWidth - innerWidth),
        ),
      );
    }
    const transfer = await admin.evaluate(() =>
      performance.getEntriesByType('resource').reduce(
        (value, entry) => {
          if (entry.name.endsWith('.js')) {
            value.jsBytes += entry.transferSize;
            value.chunks++;
          }
          if (new URL(entry.name).pathname.startsWith('/api/v1/'))
            value.apiRequests++;
          return value;
        },
        { jsBytes: 0, chunks: 0, apiRequests: 0 },
      ),
    );
    assert.deepEqual(widths, [0, 0, 0, 0, 0], path + ' page overflow');
    responsive.push({ path, overflowPx: widths, ...transfer });
  }
  console.log(
    'Staff viewport and route observations',
    JSON.stringify(responsive),
  );
  await open(admin, '/laboratory');
  const sortByDate = admin.getByRole('button', { name: 'Date & time' });
  await admin.keyboard.press('Tab');
  await sortByDate.focus();
  assert.equal(
    await sortByDate.evaluate((button) => button.matches(':focus-visible')),
    true,
  );
  await sortByDate.press('Enter');
  assert.match(
    await sortByDate.locator('..').getAttribute('aria-sort'),
    /^(ascending|descending)$/,
  );
  console.log(
    'PASS keyboard date sorting and visible focus on the laboratory list',
  );

  const failures = [];
  async function scenario(name, execute) {
    try {
      await execute();
    } catch (error) {
      failures.push(new Error(name, { cause: error }));
      console.error('FAIL browser ' + name, error);
    }
  }

  const clinician = await invite('CLINICIAN_1');
  const stock = await request(admin, '/operations/stock', 201, {
    name: 'Synthetic Web Batch',
    batch: 'CMS6A',
    expiresAt: '2035-01-01',
    quantity: 20,
    reorderLevel: 2,
  });
  let order;
  let prescription;
  let careEntryId;
  await scenario('clinician chart and forms', async () => {
    const pageErrors = [];
    clinician.page.on('response', (response) => {
      if (response.url().startsWith(api) && response.status() >= 400)
        console.error(
          'Clinician request rejected',
          response.request().method(),
          new URL(response.url()).pathname,
          response.status(),
        );
    });
    clinician.page.on('pageerror', (error) => {
      pageErrors.push(error.message);
      console.error('Clinician page render error', error.message);
    });
    const attendant = await invite('ATTENDANT');
    await open(attendant.page, '/triage');
    const triage = form(attendant.page);
    await pick(triage, 'Visit', visit.visitNumber);
    await triage.locator('[name=summary]').fill('Synthetic triage notes');
    await triage.locator('[name=pulse]').fill('72');
    const recordedTriage = await save(
      attendant.page,
      '/operations/care',
      triage.getByRole('button', { name: 'Save triage' }),
    );
    assert.equal(recordedTriage.details.pulse, 72);
    assert.equal(Object.hasOwn(recordedTriage.details, 'temperature'), false);
    console.log('PASS attendant triage preserves unmeasured observations');
    await open(clinician.page, '/patients');
    await clinician.page
      .locator('.patient-row')
      .filter({ hasText: patient.lastName })
      .getByRole('button', { name: 'View record' })
      .click();
    const detail = clinician.page.getByRole('dialog', {
      name: 'Patient record',
    });
    await detail
      .getByRole('row')
      .filter({ hasText: visit.visitNumber })
      .getByRole('button', { name: 'Encounter chart' })
      .click();
    const chart = clinician.page.getByRole('dialog', {
      name: 'Encounter chart',
    });
    await chart
      .getByText(/Synthetic triage notes/)
      .first()
      .waitFor();
    assert.equal(
      await chart.evaluate((dialog) => dialog.contains(document.activeElement)),
      true,
    );
    await clinician.page.keyboard.press('Escape');
    await chart.waitFor({ state: 'hidden' });
    assert.equal(
      await detail.evaluate((dialog) =>
        dialog.contains(document.activeElement),
      ),
      true,
    );
    await open(clinician.page, '/clinical');
    const clinicalForm = form(clinician.page).first();
    try {
      await pick(clinicalForm, 'Visit', visit.visitNumber);
    } catch (error) {
      const activity = await clinician.page.evaluate(() => ({
        headings: [...document.querySelectorAll('h1')].map(
          (h) => h.textContent,
        ),
        forms: document.querySelectorAll('form.module-form').length,
      }));
      throw new Error(JSON.stringify({ ...activity, pageErrors }), {
        cause: error,
      });
    }
    await clinicalForm
      .locator('[name=summary]')
      .fill('Synthetic clinical note');
    await clinicalForm
      .locator('[name=diagnosis]')
      .fill('Synthetic observation');
    await clinicalForm.locator('[name=plan]').fill('Synthetic follow-up');
    const note = await save(
      clinician.page,
      '/operations/care',
      clinicalForm.getByRole('button', { name: 'Save clinical records' }),
    );
    careEntryId = note.id;
    const noteCard = row(clinician.page, note.id);
    await noteCard.getByText('Add amendment', { exact: true }).click();
    await noteCard
      .getByLabel('Correction / addendum')
      .fill('Synthetic correction to assessment');
    await noteCard
      .getByLabel('Reason', { exact: true })
      .fill('Synthetic documentation correction');
    await save(
      clinician.page,
      '/workflows/care/' + note.id + '/amendments',
      noteCard.getByRole('button', { name: 'Save amendment' }),
    );
    await noteCard
      .getByText('Synthetic clinical note', { exact: true })
      .waitFor();
    await noteCard
      .getByText('Synthetic correction to assessment', { exact: false })
      .waitFor();
    console.log('PASS clinical note correction preserves the original');
    await open(clinician.page, '/laboratory');
    await pick(form(clinician.page), 'Visit', visit.visitNumber);
    await form(clinician.page)
      .locator('[name=testName]')
      .fill('Synthetic role investigation');
    order = await save(
      clinician.page,
      '/operations/labs',
      form(clinician.page).getByRole('button', { name: 'Save laboratory' }),
    );
    await open(clinician.page, '/clinical');
    const prescriptionForm = form(clinician.page).filter({
      has: clinician.page.getByRole('button', { name: 'Save prescriptions' }),
    });
    await pick(prescriptionForm, 'Visit', visit.visitNumber);
    await pick(prescriptionForm, 'Medicine batch', 'CMS6A');
    await prescriptionForm.locator('[name=quantity]').fill('3');
    await prescriptionForm
      .locator('[name=instructions]')
      .fill('Synthetic instructions');
    prescription = await save(
      clinician.page,
      '/operations/prescriptions',
      prescriptionForm.getByRole('button', { name: 'Save prescriptions' }),
    );
    await open(clinician.page, '/visits');
    const workflow = clinician.page
      .getByRole('row')
      .filter({ hasText: visit.visitNumber });
    const next = workflow.getByLabel('Next visit status');
    const permitted =
      (await next
        .locator('option:not([disabled])')
        .first()
        .getAttribute('value')) ??
      (await next.locator('option:not([disabled])').first().innerText());
    await next.selectOption(permitted);
    await save(
      clinician.page,
      '/visits/' + visit.id + '/status',
      workflow.getByRole('button', { name: 'Update', exact: true }),
    );
    console.log(
      'PASS clinician chart with triage, clinical note, laboratory order, prescription and visit transition',
    );
  });

  await scenario('laboratory technician', async () => {
    order ??= await request(admin, '/operations/labs', 201, {
      visitId: visit.id,
      testName: 'Synthetic standalone laboratory fixture',
    });
    const lab = await invite('LAB_TECHNICIAN');
    await open(lab.page, '/laboratory');
    await row(lab.page, order.id)
      .getByLabel('Final result')
      .fill('Synthetic verified laboratory result');
    await save(
      lab.page,
      '/operations/labs/' + order.id + '/result',
      row(lab.page, order.id).getByRole('button', {
        name: 'Save final result',
      }),
    );
    await row(lab.page, order.id)
      .getByText('Synthetic verified laboratory result', { exact: false })
      .first()
      .waitFor();
    assert.equal(
      await row(lab.page, order.id)
        .getByRole('button', { name: 'Save final result' })
        .count(),
      0,
    );
    await row(lab.page, order.id)
      .getByText('Add amendment', { exact: true })
      .click();
    await row(lab.page, order.id)
      .getByLabel('Correction / addendum')
      .fill('Synthetic laboratory amendment');
    await row(lab.page, order.id)
      .getByLabel('Reason', { exact: true })
      .fill('Synthetic quality review');
    await save(
      lab.page,
      '/workflows/labs/' + order.id + '/amendments',
      row(lab.page, order.id).getByRole('button', { name: 'Save amendment' }),
    );
    console.log(
      'PASS laboratory technician finalization, read-only result and amendment',
    );
  });

  await scenario('pharmacy dispensing and stock', async () => {
    prescription ??= await request(admin, '/operations/prescriptions', 201, {
      visitId: visit.id,
      stockItemId: stock.id,
      quantity: 3,
      instructions: 'Synthetic standalone dispensing fixture',
    });
    const pharmacy = await invite('PHARMACIST');
    await open(pharmacy.page, '/prescriptions');
    await save(
      pharmacy.page,
      '/operations/prescriptions/' + prescription.id + '/dispense',
      row(pharmacy.page, prescription.id).getByRole('button', {
        name: 'Dispense prescription',
      }),
    );
    await row(pharmacy.page, prescription.id)
      .getByText(/^Dispensed /)
      .waitFor();
    assert.equal(
      await row(pharmacy.page, prescription.id)
        .getByRole('button', { name: 'Dispense prescription' })
        .count(),
      0,
    );
    await open(pharmacy.page, '/pharmacy');
    await row(pharmacy.page, stock.id)
      .getByText(/17 units/)
      .waitFor();
    await row(pharmacy.page, stock.id).locator('[name=quantity]').fill('2');
    await row(pharmacy.page, stock.id)
      .locator('[name=reason]')
      .fill('Synthetic replenishment');
    await save(
      pharmacy.page,
      '/operations/stock/' + stock.id + '/movements',
      row(pharmacy.page, stock.id).getByRole('button', {
        name: 'Adjust stock',
      }),
    );
    await row(pharmacy.page, stock.id)
      .getByText(/19 units/)
      .waitFor();
    const adjustmentUrl = api + '/operations/stock/' + stock.id + '/movements';
    const stockCard = row(pharmacy.page, stock.id);
    await stockCard.locator('[name=quantity]').fill('1');
    await stockCard
      .locator('[name=reason]')
      .fill('Synthetic pending adjustment');
    // Inject a single conflict to prove the UI preserves a draft when a
    // refetch returns the same record. The committed adjustment above is real.
    await pharmacy.page.route(adjustmentUrl, (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      return route.fulfill({
        status: 409,
        headers: {
          'access-control-allow-origin': base,
          'access-control-allow-credentials': 'true',
        },
        json: { message: 'Synthetic stock conflict' },
      });
    });
    const [refresh] = await Promise.all([
      pharmacy.page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith('/operations/stock') &&
          response.request().method() === 'GET',
      ),
      stockCard.getByRole('button', { name: 'Adjust stock' }).click(),
    ]);
    assert.ok(refresh.ok());
    await pharmacy.page
      .getByRole('alert')
      .filter({ hasText: 'Synthetic stock conflict' })
      .waitFor();
    assert.equal(await stockCard.locator('[name=quantity]').inputValue(), '1');
    assert.equal(
      await stockCard.locator('[name=reason]').inputValue(),
      'Synthetic pending adjustment',
    );
    await pharmacy.page.unroute(adjustmentUrl);
    console.log('PASS stock conflict refresh preserves the draft');
    await open(pharmacy.page, '/inventory');
    await pharmacy.page
      .getByText(/Synthetic replenishment/)
      .first()
      .waitFor();
    console.log(
      'PASS pharmacist dispensing, prevention of repeat dispensing, stock adjustment and movement history',
    );
  });

  await scenario('inpatient, recovery and catering', async () => {
    const inpatient = await request(admin, '/visits', 201, {
      patientId: patient.id,
      type: 'INPATIENT',
      reason: 'Synthetic admission',
    });
    const firstBed = await request(admin, '/workflows/beds', 201, {
      ward: 'Synthetic Wing',
      name: 'Alpha',
    });
    const secondBed = await request(admin, '/workflows/beds', 201, {
      ward: 'Synthetic Wing',
      name: 'Bravo',
    });
    await open(clinician.page, '/admissions');
    const admit = clinician.page
      .locator('form.inpatient-form')
      .filter({ hasText: 'Admit a patient' });
    await pick(admit, 'Visit', inpatient.visitNumber);
    await admit.locator('[name=bedId]').selectOption(firstBed.id);
    await admit.locator('[name=clinicianId]').selectOption(clinician.id);
    await admit
      .locator('[name=reason]')
      .fill('Synthetic observation overnight');
    const admission = await save(
      clinician.page,
      '/workflows/admissions',
      admit.getByRole('button', { name: 'Admit patient' }),
    );
    const admitted = clinician.page.locator('#admission-' + admission.id);
    await admitted
      .getByText(/Synthetic Wing\/Alpha/)
      .first()
      .waitFor();
    await admitted.locator('[name=bedId]').selectOption(secondBed.id);
    await admitted
      .locator('[name=reason]')
      .first()
      .fill('Synthetic bed transfer');
    const transferPath = '/workflows/admissions/' + admission.id + '/transfer';
    const transfer = admitted.getByRole('button', { name: 'Transfer patient' });
    await clinician.page.route(api + transferPath, (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      return route.fulfill({
        status: 409,
        headers: {
          'access-control-allow-origin': base,
          'access-control-allow-credentials': 'true',
        },
        json: { message: 'Synthetic bed conflict' },
      });
    });
    try {
      const [availability] = await Promise.all([
        clinician.page.waitForResponse(
          (response) => response.url() === api + '/workflows/beds',
        ),
        transfer.click(),
      ]);
      assert.ok(availability.ok());
      await clinician.page
        .getByRole('alert')
        .filter({ hasText: 'Synthetic bed conflict' })
        .waitFor();
      assert.equal(
        await admitted.locator('[name=reason]').inputValue(),
        'Synthetic bed transfer',
      );
    } finally {
      await clinician.page.unroute(api + transferPath);
    }
    await save(clinician.page, transferPath, transfer);
    await admitted
      .getByText(/Synthetic Wing\/Bravo/)
      .first()
      .waitFor();
    assert.equal(
      await clinician.page
        .locator(
          'form.inpatient-form select[name=bedId] option[value="' +
            firstBed.id +
            '"]',
        )
        .count(),
      1,
    );

    for (const [role, path, details] of [
      [
        'RECOVERY_NURSE',
        '/recovery',
        ['observation', 'Synthetic recovery observation'],
      ],
      ['CATERING_STAFF', '/catering', ['diet', 'Synthetic meal request']],
    ]) {
      const actor = await invite(role);
      await open(actor.page, path);
      await pick(form(actor.page), 'Visit', inpatient.visitNumber);
      await form(actor.page)
        .locator('[name=summary]')
        .fill('Synthetic department note ' + role);
      await form(actor.page)
        .locator('[name=' + details[0] + ']')
        .fill(details[1]);
      await save(
        actor.page,
        '/operations/care',
        form(actor.page).getByRole('button', { name: /^Save / }),
      );
      await actor.page
        .getByText('Synthetic department note ' + role, { exact: true })
        .first()
        .waitFor();
    }
    console.log(
      'PASS recovery and catering role-specific notes through department forms',
    );
    await admitted.getByText('Discharge patient', { exact: true }).click();
    await admitted
      .locator('[name=summary]')
      .fill('Synthetic discharge and follow-up summary');
    await save(
      clinician.page,
      '/workflows/admissions/' + admission.id + '/discharge',
      admitted.getByRole('button', { name: 'Discharge and release bed' }),
    );
    await clinician.page
      .getByRole('combobox', { name: 'Admissions', exact: true })
      .selectOption('DISCHARGED');
    await admitted
      .getByText(
        /^Discharge summary: Synthetic discharge and follow-up summary/,
      )
      .waitFor();
    const visits = await request(
      clinician.page,
      '/visits?search=' + inpatient.visitNumber,
      200,
    );
    assert.equal(
      visits.find(({ id }) => id === inpatient.id)?.status,
      'DISCHARGED',
    );
    console.log(
      'PASS clinician admission, bed transfer, previous-bed availability and discharge',
    );
  });
  await scenario('appointment management', async () => {
    await open(admin, '/appointments');
    await pick(form(admin), 'Patient', patient.patientNumber);
    await form(admin).locator('[name=scheduledAt]').fill('2034-03-01T10:00');
    await form(admin)
      .locator('[name=reason]')
      .fill('Synthetic appointment via UI');
    const appointment = await save(
      admin,
      '/operations/appointments',
      form(admin).getByRole('button', { name: 'Save appointments' }),
    );
    await save(
      admin,
      '/operations/appointments/' + appointment.id + '/status',
      row(admin, appointment.id).getByRole('button', { name: 'Mark attended' }),
    );
    await row(admin, appointment.id)
      .getByText(/Synthetic appointment via UI · ATTENDED/)
      .waitFor();
    console.log('PASS appointment creation and attended transition');
  });
  await scenario('billing and reports', async () => {
    const cashier = await invite('CASHIER');
    const accountant = await invite('ACCOUNTANT');
    await open(cashier.page, '/billing');
    await pick(form(cashier.page), 'Visit', visit.visitNumber);
    await form(cashier.page)
      .locator('[name=description]')
      .fill('Synthetic UI charge');
    await form(cashier.page).locator('[name=amount]').fill('250');
    const invoice = await save(
      cashier.page,
      '/operations/invoices',
      form(cashier.page).getByRole('button', { name: /^Save / }),
    );
    const invoiceCard = row(cashier.page, invoice.id);
    await invoiceCard.locator('[name=amount]').fill('100');
    await invoiceCard.locator('[name=reference]').fill('PHASE6A-CASH-1');
    await save(
      cashier.page,
      '/operations/invoices/' + invoice.id + '/payments',
      invoiceCard.getByRole('button', { name: 'Record payment' }),
    );
    await invoiceCard.getByText(/Receipt PHASE6A-CASH-1/).waitFor();
    await open(accountant.page, '/billing');
    const finance = row(accountant.page, invoice.id);
    await finance
      .getByText('Correct recorded payment', { exact: true })
      .click();
    await finance
      .locator('[name=reason]')
      .fill('Synthetic duplicate cash entry');
    const payments = await request(
      accountant.page,
      '/operations/invoices',
      200,
    );
    const payment = payments
      .find(({ id }) => id === invoice.id)
      .payments.find(({ reference }) => reference === 'PHASE6A-CASH-1');
    await save(
      accountant.page,
      '/workflows/payments/' + payment.id + '/reverse',
      finance.getByRole('button', { name: 'Confirm reversal' }),
    );
    await finance
      .getByText(/Reversed: Synthetic duplicate cash entry/)
      .waitFor();
    await open(accountant.page, '/accounting');
    await form(accountant.page)
      .locator('[name=description]')
      .fill('Synthetic UI supplies');
    await form(accountant.page)
      .locator('[name=category]')
      .selectOption('SUPPLIES');
    await form(accountant.page).locator('[name=amount]').fill('60');
    await form(accountant.page)
      .locator('[name=reference]')
      .fill('PHASE6A-EXPENSE-1');
    await form(accountant.page)
      .locator('[name=incurredAt]')
      .fill(new Date().toISOString().slice(0, 10));
    await save(
      accountant.page,
      '/operations/expenses',
      form(accountant.page).getByRole('button', { name: /^Save / }),
    );
    await open(accountant.page, '/reports');
    const [csv] = await Promise.all([
      accountant.page.waitForEvent('download'),
      accountant.page
        .getByRole('button', { name: 'Download CSV', exact: true })
        .click(),
    ]);
    assert.match(csv.suggestedFilename(), /\.csv$/);
    await open(admin, '/reports');
    await admin.getByText('Filters & download', { exact: true }).click();
    const [pdf] = await Promise.all([
      admin.waitForEvent('download'),
      admin
        .getByRole('button', { name: 'Download PDF report', exact: true })
        .click(),
    ]);
    assert.match(pdf.suggestedFilename(), /\.pdf$/);
    console.log(
      'PASS invoice, cash record, authorized reversal, expense, reports, CSV and PDF',
    );
  });
  await scenario('employee management', async () => {
    await open(admin, '/employees');
    const staffForm = admin.locator('form').filter({
      has: admin.getByRole('button', { name: 'Create employee login' }),
    });
    await staffForm.locator('[name=firstName]').fill('Synthetic');
    await staffForm.locator('[name=lastName]').fill('UiEmployee');
    const uiEmail = `phase6a-ui-employee-${randomUUID()}@example.test`;
    await staffForm.locator('[name=email]').fill(uiEmail);
    await staffForm
      .locator('select')
      .filter({
        has: admin.getByRole('option', { name: 'Choose an account role' }),
      })
      .selectOption('RECEPTIONIST');
    const employee = await save(
      admin,
      '/operations/staff',
      staffForm.getByRole('button', { name: 'Create employee login' }),
    );
    const firstLink = await mail(uiEmail, 'invitation');
    await admin.getByLabel('Search employees').fill(uiEmail);
    const employeeRow = admin.getByRole('row').filter({ hasText: uiEmail });
    await employeeRow
      .getByRole('button', { name: 'View', exact: true })
      .click();
    await admin
      .getByRole('button', { name: 'Reset password', exact: true })
      .click();
    await save(
      admin,
      '/operations/staff/' + employee.id + '/password',
      admin.getByRole('button', { name: 'Generate temporary password' }),
    );
    const secondLink = await mail(uiEmail, 'invitation', firstLink);
    assert.ok(firstLink !== secondLink, 'Replacement invitation differs');
    await employeeRow
      .getByRole('button', { name: 'View', exact: true })
      .click();
    await admin
      .getByRole('button', { name: 'Edit roles', exact: true })
      .click();
    await admin.locator('#employee-role-ATTENDANT').check();
    await save(
      admin,
      '/operations/staff/' + employee.id + '/role',
      admin.getByRole('button', { name: 'Update Roles' }),
    );
    console.log(
      'PASS employee provisioning, replacement invitation and role assignment',
    );
  });
  await scenario('complete outpatient visit and retain history', async () => {
    await open(clinician.page, '/visits');
    const workflow = clinician.page
      .getByRole('row')
      .filter({ hasText: visit.visitNumber });
    for (const status of ['IN_PROGRESS', 'COMPLETED']) {
      const next = workflow.getByRole('combobox', {
        name: 'Next visit status',
      });
      assert.equal(
        await next
          .locator('option')
          .filter({ hasText: /^ADMITTED$/ })
          .count(),
        0,
      );
      await next.selectOption(status);
      await save(
        clinician.page,
        '/visits/' + visit.id + '/status',
        workflow.getByRole('button', { name: 'Update', exact: true }),
      );
    }
    const chart = await request(
      clinician.page,
      '/workflows/chart/' + visit.id,
      200,
    );
    assert.equal(chart.status, 'COMPLETED');
    assert.ok(
      chart.careEntries.some(
        (item) => item.summary === 'Synthetic clinical note',
      ),
    );
    assert.ok(
      chart.labOrders.some(
        (item) => item.id === order.id && item.status === 'RESULTED',
      ),
    );
    assert.ok(
      chart.prescriptions.some(
        (item) => item.id === prescription.id && item.dispensedAt,
      ),
    );
    console.log(
      'PASS outpatient journey complete with preserved care, lab and dispensing history',
    );
    await open(admin, '/patients');
    const createVisit = admin.locator('#open-visit form');
    await pick(createVisit, 'Patient', patient.patientNumber);
    await createVisit
      .getByLabel('Reason', { exact: true })
      .fill('Synthetic follow-up appointment');
    const returning = await save(
      admin,
      '/visits',
      createVisit.getByRole('button', { name: 'Open visit' }),
    );
    assert.notEqual(returning.id, visit.id);
    assert.equal(returning.patient.patientNumber, patient.patientNumber);
    assert.deepEqual(
      await request(clinician.page, '/workflows/chart/' + visit.id, 200),
      chart,
    );
    console.log(
      'PASS returning patient visit retains the previous chart unchanged',
    );
  });

  if (failures.length) {
    throw new AggregateError(failures, 'One or more role workflows failed');
  }
  return { actorId: clinician.id, careEntryId, visitId: visit.id };
};
