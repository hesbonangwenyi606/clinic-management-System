const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { isAbsolute, join } = require('node:path');
const { promisify } = require('node:util');
const { chromium } = require(
  process.env.CMS_TEST_PLAYWRIGHT_MODULE ?? 'playwright-core',
);
const { authenticator } = require('otplib');
const base = process.env.CMS_TEST_WEB_URL ?? 'http://localhost:3000',
  api = (process.env.CMS_TEST_API_URL ?? 'http://localhost:3001') + '/api/v1',
  inbox = process.env.CMS_TEST_INBOX_URL;
assert.equal(process.env.CMS_TEST_DATABASE, 'true');
assert.match(new URL(process.env.DATABASE_URL).pathname, /_test$/);
assert.equal(process.env.SMTP_LOCAL_CAPTURE, 'true');
assert.equal(new URL(inbox).hostname, '127.0.0.1');
for (const url of [base, api]) {
  assert.equal(new URL(url).hostname, 'localhost');
  assert.ok(['http:', 'https:'].includes(new URL(url).protocol));
}
if (new URL(base).protocol === 'https:')
  assert.equal(new URL(api).origin, base);
const emailWorkerControl = process.env.CMS_TEST_EMAIL_WORKER_CONTROL;
const runFile = promisify(execFile);
if (emailWorkerControl) {
  assert.ok(isAbsolute(emailWorkerControl));
  assert.equal(process.env.CMS_BACKGROUND_JOBS, 'true');
}
async function withEmailWorkerStopped(work) {
  if (!emailWorkerControl) return work();
  try {
    await runFile(emailWorkerControl, ['pause'], { timeout: 60_000 });
    return await work();
  } finally {
    await runFile(emailWorkerControl, ['resume'], { timeout: 60_000 });
  }
}
async function assertNoCapturedMail(email, subject) {
  const response = await fetch(inbox + '/api/v1/messages');
  assert.equal(response.status, 200);
  const { messages } = await response.json();
  assert.ok(
    !messages.some(
      (message) =>
        message.Subject === subject &&
        message.To.some((to) => to.Address === email),
    ),
  );
}
const password = 'Synthetic browser activation meadow';
const changed = 'Replacement browser passphrase river';
async function screenshot(page, filename) {
  const directory = process.env.CMS_TEST_SCREENSHOT_DIR;
  if (directory)
    await page.screenshot({
      path: join(directory, filename),
      animations: 'disabled',
      fullPage: true,
    });
}
async function mail(email, purpose, previousLink) {
  for (let i = 0; i < (emailWorkerControl ? 75 : 35); i++) {
    const { messages } = await fetch(inbox + '/api/v1/messages').then((r) =>
      r.json(),
    );
    for (const message of messages.filter((m) =>
      m.To.some((t) => t.Address === email),
    )) {
      const { Text } = await fetch(
        inbox + '/api/v1/message/' + message.ID,
      ).then((r) => r.json());
      const link = Text?.match(
        /https?:\/\/localhost(?::\d+)?\/\S*#auth=(invitation|verify|reset)&token=[\w-]{43}/,
      )?.[0];
      if (
        link &&
        link !== previousLink &&
        new URL(link).origin === base &&
        new URLSearchParams(new URL(link).hash.slice(1)).get('auth') === purpose
      )
        return link;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw Error('No captured email for ' + purpose);
}
async function request(
  page,
  route,
  status,
  body,
  method = body ? 'POST' : 'GET',
) {
  const result = await page.evaluate(
    async ({ url, body, method }) => {
      const r = await fetch(url, {
        method,
        credentials: 'include',
        ...(body
          ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            }
          : {}),
      });
      return { status: r.status, data: await r.json() };
    },
    { url: api + route, method, body },
  );
  assert.equal(result.status, status, route);
  return result.data;
}
async function login(page, email, password, status = 201) {
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(password);
  const [r] = await Promise.all([
    page.waitForResponse((r) => r.url() === api + '/auth/login'),
    page.getByRole('button', { name: 'Sign in', exact: true }).click(),
  ]);
  assert.equal(r.status(), status);
}
async function signOut(page) {
  const oldCookie = (await page.context().cookies(api)).find(
    (cookie) => cookie.name === 'cms_session',
  );
  assert.ok(oldCookie?.httpOnly);
  assert.equal(oldCookie.sameSite, 'Strict');
  if (new URL(base).protocol === 'https:') {
    assert.equal(oldCookie.secure, true);
    assert.equal(oldCookie.domain, 'localhost');
    assert.equal(oldCookie.path, '/api/v1');
  }
  const direct = page.getByRole('button', { name: 'Sign out', exact: true });
  if (!(await direct.first().isVisible()))
    await page.getByLabel('Account settings').first().click();
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url() === api + '/auth/logout'),
    direct.last().click(),
  ]);
  assert.ok(response.ok());
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  await request(page, '/auth/me', 401);
  const revoked = await fetch(api + '/auth/me', {
    headers: { Cookie: oldCookie.name + '=' + oldCookie.value },
  });
  assert.equal(revoked.status, 401);
}
async function setPassword(page, link, value, notice) {
  await page.goto(link);
  await page.locator('input[name=password]').fill(value);
  await page.locator('input[name=confirmation]').fill(value);
  await page.getByRole('button', { name: 'Set password' }).click();
  await page.getByText(notice).waitFor();
  assert.equal(new URL(page.url()).hash, '');
}
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CMS_TEST_CHROMIUM ?? '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox'],
  });
  try {
    const admin = await browser.newPage();
    await admin.goto(base);
    await admin.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    const authOverflow = [];
    for (const width of [375, 768, 1024, 1440, 1920]) {
      await admin.setViewportSize({ width, height: 900 });
      authOverflow.push(
        await admin.evaluate(() =>
          Math.max(0, document.documentElement.scrollWidth - innerWidth),
        ),
      );
    }
    console.log(
      'Authentication viewport overflow pixels',
      JSON.stringify(authOverflow),
    );
    await admin.setViewportSize({ width: 1440, height: 900 });

    await login(
      admin,
      process.env.CMS_BOOTSTRAP_ADMIN_EMAIL,
      process.env.CMS_BOOTSTRAP_ADMIN_PASSWORD,
    );
    const key = await admin.locator('code').innerText();
    await request(admin, '/auth/me', 401);
    // Use the previous step for enrollment and leave room for browser and
    // API work before that step falls outside the server's tolerance.
    const untilNextStep = 30_000 - (Date.now() % 30_000);
    if (untilNextStep < 6_000)
      await new Promise((resolve) => setTimeout(resolve, untilNextStep + 250));
    await admin
      .locator('input[name=code]')
      .fill(authenticator.clone({ epoch: Date.now() - 30000 }).generate(key));
    const [enrollmentResponse] = await Promise.all([
      admin.waitForResponse(
        (response) =>
          response.url() === api + '/auth/mfa' &&
          response.request().method() === 'POST',
      ),
      admin.getByRole('button', { name: 'Verify code' }).click(),
    ]);
    assert.equal(
      enrollmentResponse.status(),
      201,
      'administrator initial MFA enrollment',
    );
    await admin.getByRole('button', { name: 'Continue to dashboard' }).click();
    await request(admin, '/auth/me', 200);
    await signOut(admin);
    await login(
      admin,
      process.env.CMS_BOOTSTRAP_ADMIN_EMAIL,
      process.env.CMS_BOOTSTRAP_ADMIN_PASSWORD,
    );
    await admin
      .getByRole('heading', { name: 'Authenticator verification' })
      .waitFor();
    await admin.locator('input[name=code]').fill(authenticator.generate(key));
    await admin.getByRole('button', { name: 'Verify code' }).click();
    await admin.getByLabel('Account settings').first().waitFor();
    console.log(
      'PASS browser privileged enrollment and sign-in, restricted pre-MFA access, dashboard session',
    );
    const runId = randomUUID();
    const uniqueLetters = [...runId.replaceAll('-', '').slice(0, 10)]
      .map((digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)))
      .join('');
    const paymentPreviewLastName = `Paymentpreview${uniqueLetters}`;
    const employee = `browser-employee-${runId}@example.test`,
      patientEmail = `browser-patient-${runId}@example.test`,
      newEmail = `browser-new-${runId}@example.test`;
    const emp = await withEmailWorkerStopped(async () => {
      const account = await request(admin, '/operations/staff', 201, {
        email: employee,
        firstName: 'Synthetic',
        lastName: 'Employee',
        role: 'RECEPTIONIST',
      });
      if (emailWorkerControl) {
        assert.equal(account.queued, true);
        await assertNoCapturedMail(
          employee,
          'Activate your Clinic CMS account',
        );
      }
      return account;
    });
    const patient = await request(admin, '/patients', 201, {
      firstName: 'Synthetic',
      lastName: 'BrowserOwner',
    });
    const other = await request(admin, '/patients', 201, {
      firstName: 'Synthetic',
      lastName: 'Unrelated',
    });
    await request(admin, '/operations/staff', 201, {
      email: patientEmail,
      firstName: 'Synthetic',
      lastName: 'Patient',
      role: 'PATIENT',
      patientId: patient.id,
    });
    const user = await (await browser.newContext()).newPage();
    const originalInvitation = await mail(employee, 'invitation');
    await user.goto(base);
    await user.getByRole('button', { name: 'Forgot password?' }).click();
    await user.waitForURL(base + '/forgot-password');
    await user.getByRole('combobox').selectOption('invitation');
    await user.locator('input[name=email]').fill(employee);
    await user.getByRole('button', { name: 'Send link' }).click();
    await user
      .getByText('If the account is eligible, a link will arrive by email.')
      .waitFor();
    await setPassword(
      user,
      await mail(employee, 'invitation', originalInvitation),
      password,
      'Account activated. Sign in to continue.',
    );
    console.log(
      'PASS browser invitation resend delivered a replacement activation link',
    );
    await login(user, employee, 'Incorrect synthetic password', 401);
    await login(user, employee, password);
    await request(user, '/auth/me', 200);
    await request(user, '/operations/dashboard', 200);
    console.log(
      'PASS delivered employee invitation, activation, rejected wrong password, staff sign-in',
    );
    const disallowed = [];
    const captureDepartmentRequests = (r) => {
      if (r.url().startsWith(api + '/operations/labs'))
        disallowed.push(r.url());
    };
    user.on('request', captureDepartmentRequests);
    await user.goto(base + '/laboratory');
    await user
      .getByRole('heading', { name: 'Work area unavailable' })
      .waitFor();
    assert.deepEqual(disallowed, []);
    user.off('request', captureDepartmentRequests);
    await request(user, '/operations/labs', 403);
    await user.getByRole('button', { name: 'Return to dashboard' }).click();
    await user.waitForURL(base + '/dashboard');
    await user.goBack();
    await user
      .getByRole('heading', { name: 'Work area unavailable' })
      .waitFor();
    await user.goForward();
    await user.waitForURL(base + '/dashboard');
    console.log(
      'PASS unauthorized direct work area, no department request, and browser history',
    );
    await user.goto(base + '/patients');
    await user.getByRole('heading', { name: 'Patient Desk' }).waitFor();
    await user
      .getByRole('searchbox', { name: 'Search patients' })
      .fill('BrowserOwner');
    const patientRow = user
      .locator('.patient-row')
      .filter({ hasText: 'Synthetic BrowserOwner' });
    await patientRow.getByRole('button', { name: 'View record' }).click();
    const dialog = user.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Edit patient' }).click();
    await dialog
      .getByLabel('Last name', { exact: true })
      .fill('BrowserUpdated');
    assert.equal(await dialog.getByLabel('Medical alerts').count(), 0);
    const [patientUpdate] = await Promise.all([
      user.waitForResponse(
        (r) =>
          r.url() === api + '/patients/' + patient.id &&
          r.request().method() === 'PATCH',
      ),
      dialog.getByRole('button', { name: 'Save patient' }).click(),
    ]);
    assert.equal(patientUpdate.status(), 200, await patientUpdate.text());
    assert.equal((await patientUpdate.json()).lastName, 'BrowserUpdated');
    await dialog.waitFor({ state: 'hidden' });
    const visitForm = user.locator('#open-visit');
    const visitPatient = visitForm.getByRole('combobox', {
      name: 'Patient',
      exact: true,
    });
    await visitPatient.click();
    const [patientSearch] = await Promise.all([
      user.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === '/api/v1/patients' &&
          new URL(r.url()).searchParams.get('search') === 'BrowserUpdated',
      ),
      visitPatient.fill('BrowserUpdated'),
    ]);
    assert.equal(patientSearch.status(), 200);
    assert.ok(
      (await patientSearch.json()).items.some(({ id }) => id === patient.id),
    );
    await visitForm.getByRole('option', { name: /BrowserUpdated/ }).click();
    await visitForm
      .getByLabel('Reason', { exact: true })
      .fill('Synthetic reception visit');
    await Promise.all([
      user.waitForResponse(
        (r) =>
          r.url() === api + '/visits' &&
          r.request().method() === 'POST' &&
          r.status() === 201,
      ),
      visitForm.getByRole('button', { name: 'Open visit' }).click(),
    ]);
    console.log(
      'PASS receptionist patient search, administrative details, demographics edit and visit creation',
    );
    const registration = user.locator('#register-patient');
    const demographics = {
      firstName: 'Synthetic',
      lastName: paymentPreviewLastName,
      dateOfBirth: '1990-01-15',
    };
    const duplicateCandidate = await request(
      admin,
      '/patients',
      201,
      demographics,
    );
    const secondCandidate = await request(
      admin,
      '/patients',
      201,
      demographics,
    );
    assert.notEqual(
      duplicateCandidate.patientNumber,
      secondCandidate.patientNumber,
    );
    await registration
      .getByLabel('First name', { exact: true })
      .fill('Synthetic');
    await registration
      .getByLabel('Last name', { exact: true })
      .fill(paymentPreviewLastName);
    await registration
      .locator('select[name=patientAction]')
      .selectOption('ROUTINE');
    const paymentRequests = [];
    const observePayment = (r) => {
      if (r.url().startsWith(api + '/mpesa/') && r.method() === 'POST')
        paymentRequests.push(r.url());
    };
    user.on('request', observePayment);
    await registration
      .getByRole('button', { name: 'Continue to Payment' })
      .click();
    await registration
      .getByText(duplicateCandidate.patientNumber, { exact: false })
      .waitFor();
    await registration
      .getByText(secondCandidate.patientNumber, { exact: false })
      .waitFor();
    assert.equal(paymentRequests.length, 0);
    await registration
      .getByRole('button', { name: 'Continue after identity review' })
      .click();
    console.log(
      'PASS possible duplicate review with a synthetic existing patient',
    );
    await user.getByRole('heading', { name: 'Consultation Fee' }).waitFor();
    await user
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('button', { name: 'Dashboard', exact: true })
      .click();
    await user.waitForURL(base + '/dashboard');
    await user.goBack();
    await user.waitForURL(base + '/patients');
    await user.getByRole('heading', { name: 'Consultation Fee' }).waitFor();

    user.off('request', observePayment);
    assert.deepEqual(paymentRequests, []);
    console.log(
      'PASS registration form and consultation-payment preview, with no provider request',
    );
    if (process.env.CMS_TEST_DARAJA_FIXTURE_URL) {
      const fixture = new URL(
        '/synthetic-callback',
        process.env.CMS_TEST_DARAJA_FIXTURE_URL,
      );
      assert.equal(fixture.hostname, '127.0.0.1');
      if (process.env.CMS_TEST_DARAJA_TRACE === 'true') {
        user.on('request', (request) => {
          if (request.url().includes('/mpesa/consultation'))
            console.log(
              `synthetic-browser-request ${request.method()} ${new URL(request.url()).pathname}`,
            );
        });
        user.on('response', (response) => {
          if (response.url().includes('/mpesa/consultation'))
            console.log(
              `synthetic-browser-response ${response.status()} ${new URL(response.url()).pathname}`,
            );
        });
      }
      await user.getByLabel('M-PESA Phone Number').fill('0712345678');
      const sendPayment = user.getByRole('button', {
        name: /Send STK Push/,
      });
      if (process.env.CMS_TEST_DARAJA_TRACE === 'true')
        console.log(
          `synthetic-payment-button-enabled ${await sendPayment.isEnabled()}`,
        );
      const [start] = await Promise.all([
        user.waitForResponse(
          (response) =>
            response.url() === api + '/mpesa/consultation' &&
            response.request().method() === 'POST',
        ),
        sendPayment.click(),
      ]);
      assert.equal(start.status(), 201);
      assert.equal((await start.json()).status, 'PENDING');
      await user
        .getByText('Awaiting payment confirmation', { exact: true })
        .waitFor();
      await user.reload();
      await user
        .getByText('Awaiting payment confirmation', { exact: true })
        .waitFor();
      const { token, body } = await fetch(fixture).then((response) =>
        response.json(),
      );
      for (let repeat = 0; repeat < 2; repeat++) {
        const callback = await fetch(api + '/mpesa/callback/' + token, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        assert.equal(callback.status, 201);
      }
      await user.getByRole('heading', { name: 'Successfully paid' }).waitFor();
      const matches = await request(
        admin,
        '/patients?search=' + encodeURIComponent(paymentPreviewLastName),
        200,
      );
      assert.equal(
        matches.items.filter((patient) => patient.firstName === 'Synthetic')
          .length,
        3,
      );
      const invoices = await request(admin, '/operations/invoices', 200);
      assert.equal(
        invoices
          .flatMap((invoice) => invoice.payments)
          .filter(
            (payment) =>
              payment.reference === 'SYNBROWSER123' &&
              payment.amountCents === 10000,
          ).length,
        1,
      );
      console.log(
        'PASS browser consultation prompt, refresh recovery, duplicate Daraja fixture callback and settled receipt',
      );
    } else {
      await user.getByRole('button', { name: 'Close payment panel' }).click();
    }
    const parallelTab = await user.context().newPage();
    await parallelTab.goto(base + '/patients');
    await parallelTab.getByRole('heading', { name: 'Patient Desk' }).waitFor();
    await signOut(user);
    await parallelTab
      .getByRole('button', { name: 'Sign in', exact: true })
      .waitFor();
    assert.equal(
      await parallelTab.getByRole('heading', { name: 'Patient Desk' }).count(),
      0,
    );
    await parallelTab.close();
    console.log('PASS session change clears the second tab');
    await request(
      admin,
      '/operations/staff/' + emp.id,
      200,
      { email: newEmail, firstName: 'Synthetic', lastName: 'Employee' },
      'PATCH',
    );
    await user.waitForURL(base + '/');
    const verificationLink = new URL(await mail(newEmail, 'verify'));
    assert.equal(verificationLink.origin, base);
    await user.evaluate((hash) => {
      window.location.hash = hash;
    }, verificationLink.hash);
    await user
      .getByRole('button', { name: 'Verify email', exact: true })
      .click();
    await user.getByText('Email verified. Sign in to continue.').waitFor();
    await user.getByRole('button', { name: 'Forgot password?' }).click();
    await user.waitForURL(base + '/forgot-password');
    await user.locator('input[name=email]').fill(newEmail);
    await withEmailWorkerStopped(async () => {
      await user.getByRole('button', { name: 'Send link' }).click();
      await user
        .getByText('If the account is eligible, a link will arrive by email.')
        .waitFor();
      if (emailWorkerControl)
        await assertNoCapturedMail(newEmail, 'Reset your Clinic CMS password');
    });
    await setPassword(
      user,
      await mail(newEmail, 'reset'),
      changed,
      'Password reset. Sign in with your new password.',
    );
    await login(user, newEmail, password, 401);
    await login(user, newEmail, changed);
    await request(user, '/auth/me', 200);
    console.log(
      'PASS delivered verification and reset links, browser recovery, old-password rejection, new-password sign-in',
    );
    if (emailWorkerControl)
      console.log(
        'PASS invitation and password recovery mail persist across worker interruption',
      );
    await user.getByLabel('Account settings').first().click();
    await user
      .getByRole('button', { name: 'Change password', exact: true })
      .click();
    await user.getByLabel('Current password', { exact: true }).fill(changed);
    await user.getByLabel('New password', { exact: true }).fill(password);
    await user
      .getByLabel('Confirm new password', { exact: true })
      .fill(password);
    await user.getByRole('button', { name: 'Save password' }).click();
    await user.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    await login(user, newEmail, password);
    console.log(
      'PASS authenticated browser password change and session revocation',
    );
    const portal = await browser.newPage();
    await setPassword(
      portal,
      await mail(patientEmail, 'invitation'),
      password,
      'Account activated. Sign in to continue.',
    );
    await login(portal, patientEmail, password);
    assert.equal(
      (await request(portal, '/operations/portal', 200)).patientNumber,
      patient.patientNumber,
    );
    await request(portal, '/patients/' + other.id, 403);
    console.log(
      'PASS delivered patient invitation, activation, sign-in, ownership and unrelated patient denial',
    );
    await portal.waitForURL(base + '/portal');
    for (const width of [375, 768, 1024, 1440, 1920]) {
      await portal.setViewportSize({ width, height: 900 });
      assert.ok(
        await portal.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        'Patient portal should fit viewport ' + width,
      );
    }
    assert.equal(
      await portal.getByRole('navigation', { name: 'Main navigation' }).count(),
      0,
    );
    await portal.setViewportSize({ width: 375, height: 900 });
    await screenshot(portal, 'patient-portal-mobile.png');
    console.log('PASS separate patient view at five viewport widths');

    const visit = await request(admin, '/visits', 201, {
      patientId: other.id,
      type: 'OUTPATIENT',
      reason: 'Synthetic filter verification',
    });
    const order = await request(admin, '/operations/labs', 201, {
      visitId: visit.id,
      testName: 'Synthetic filter sample',
    });
    await request(admin, '/operations/appointments', 201, {
      patientId: patient.id,
      scheduledAt: new Date(Date.now() + 86400000).toISOString(),
      reason: 'Synthetic filter appointment',
    });
    for (const [route, area, status, marker] of [
      ['laboratory', 'labs', 'REQUESTED', 'Synthetic filter sample'],
      [
        'appointments',
        'appointments',
        'BOOKED',
        'Synthetic filter appointment',
      ],
    ]) {
      // The unchanged baseline API returned no rows with the old UI's blank status.
      assert.deepEqual(
        await request(admin, '/operations/' + area + '?status=', 200),
        [],
      );
      const matches = (response, expected) => {
        const url = new URL(response.url());
        return (
          url.pathname === '/api/v1/operations/' + area &&
          url.searchParams.get('status') === expected
        );
      };
      await Promise.all([
        admin.waitForResponse((r) => matches(r, null)),
        admin.goto(base + '/' + route),
      ]);
      await admin
        .getByRole('table')
        .first()
        .getByText(marker, { exact: true })
        .first()
        .waitFor();
      const filter = admin.getByRole('combobox').filter({
        has: admin.getByRole('option', { name: 'All statuses', exact: true }),
      });
      await filter.waitFor({ timeout: 5000 });
      const [filtered] = await Promise.all([
        admin.waitForResponse((r) => matches(r, status)),
        filter.selectOption(status, { timeout: 5000 }),
      ]);
      assert.equal(filtered.status(), 200);
      await admin.waitForURL(
        (url) => url.searchParams.get('status') === status,
      );
      await admin.reload();
      await filter.waitFor();
      assert.equal(await filter.inputValue(), status);
      await Promise.all([
        admin.waitForResponse((r) => matches(r, null)),
        filter.selectOption(''),
      ]);
      await admin
        .getByRole('table')
        .first()
        .getByText(marker, { exact: true })
        .first()
        .waitFor();
    }
    console.log(
      'PASS lab and appointment UI filters, populated results, reload and reset',
    );
    await admin.goto(base + '/laboratory');
    const orderCard = admin.locator('#record-' + order.id);
    await orderCard
      .getByLabel('Final result')
      .fill('Synthetic confirmed result');
    await Promise.all([
      admin.waitForResponse(
        (r) =>
          r.url() === api + '/operations/labs/' + order.id + '/result' &&
          r.status() === 201,
      ),
      orderCard.getByRole('button', { name: 'Save final result' }).click(),
    ]);
    await orderCard
      .getByText('Synthetic confirmed result', { exact: false })
      .first()
      .waitFor();
    assert.equal(await orderCard.getByLabel('Final result').count(), 0);
    await orderCard.getByText('Add amendment', { exact: true }).click();
    await orderCard
      .getByLabel('Correction / addendum')
      .fill('Synthetic amendment text');
    await orderCard
      .getByLabel('Reason', { exact: true })
      .fill('Synthetic validation');
    await Promise.all([
      admin.waitForResponse(
        (r) =>
          r.url() === api + '/workflows/labs/' + order.id + '/amendments' &&
          r.status() === 201,
      ),
      orderCard.getByRole('button', { name: 'Save amendment' }).click(),
    ]);
    await orderCard
      .getByText('Synthetic amendment text', { exact: false })
      .first()
      .waitFor();
    await screenshot(admin, 'laboratory-desktop.png');
    console.log('PASS clinical browser laboratory finalization and amendment');
    await signOut(user);
    console.log('PASS logout, session rejection, protected browser screen');

    await signOut(portal);
    await login(portal, newEmail, password);
    await portal.waitForURL(base + '/dashboard');
    assert.equal(
      await portal.getByText('BrowserOwner', { exact: true }).count(),
      0,
    );
    await signOut(portal);
    await login(portal, patientEmail, password);
    await portal.waitForURL(base + '/portal');
    assert.equal(
      await portal.getByRole('navigation', { name: 'Main navigation' }).count(),
      0,
    );
    await portal.reload();
    await portal
      .getByText(patient.patientNumber, { exact: true })
      .first()
      .waitFor();
    console.log(
      'PASS same-browser staff and patient account switches, portal refresh and isolated navigation',
    );

    const invite = async (role) => {
      const email = `${role.toLowerCase().replaceAll('_', '-')}-browser-${runId}@example.test`;
      const actor = await request(admin, '/operations/staff', 201, {
        email,
        firstName: 'Synthetic',
        lastName: 'Rolecheck',
        role,
      });
      const page = await browser.newPage();
      await setPassword(
        page,
        await mail(email, 'invitation'),
        password,
        'Account activated. Sign in to continue.',
      );
      await login(page, email, password);
      await page.waitForURL(base + '/dashboard');
      return { page, id: actor.id };
    };
    const financial = await require('./verify-financial-browser.cjs')({
      admin,
      base,
      api,
      request,
      patient,
      portal,
    });
    await login(user, newEmail, password);
    await require('./verify-reconciliation-browser.cjs')({
      admin,
      reception: user,
      base,
      api,
      request,
      patient,
      portal,
    });
    const clinical = await require('./verify-clinical-browser.cjs')({
      admin,
      base,
      api,
      request,
      invite,
      mail,
      patient: other,
      visit,
    });
    await require('./verify-audit-privacy-browser.cjs')({
      admin,
      reception: user,
      portal,
      base,
      api,
      request,
      patient,
      other,
      clinical,
      financial,
    });
    const axePath = process.env.CMS_TEST_FRONTEND_AXE_PATH;
    if (axePath) {
      assert.ok(isAbsolute(axePath));
      const {
        profileSyntheticBrowser,
      } = require('./profile-synthetic-browser.cjs');
      await profileSyntheticBrowser(browser, base, admin, portal, axePath);
    }
    const auditDetail = admin.getByRole('region', {
      name: 'Audit event detail',
    });
    assert.equal(await auditDetail.isVisible(), true);
    const browserState = await admin.evaluate(() =>
      JSON.stringify([
        Object.entries(localStorage),
        Object.entries(sessionStorage),
      ]),
    );
    assert.ok(!browserState.includes('PATIENT_DATA_EXPORT_GENERATED'));
    assert.ok(!browserState.includes('Clinic reviewer verified identity'));
    await signOut(admin);
    await login(admin, newEmail, password);
    await admin.waitForURL(base + '/dashboard');
    await admin.goto(base + '/audit');
    await admin
      .getByRole('heading', { name: 'Work area unavailable' })
      .waitFor();
    assert.equal(await auditDetail.count(), 0);
    await signOut(admin);
    await login(admin, patientEmail, password);
    await admin.waitForURL(base + '/portal');
    assert.equal(await auditDetail.count(), 0);
    assert.equal(
      await admin.getByText('Clinic reviewer verified identity').count(),
      0,
    );
    await request(admin, '/operations/audit-events', 403);
    console.log(
      'PASS audit detail and privacy data stay isolated after administrator, staff and patient account switching',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
