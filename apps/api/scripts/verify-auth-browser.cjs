const assert = require('node:assert/strict');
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
for (const url of [base, api]) assert.equal(new URL(url).hostname, 'localhost');
const password = 'Synthetic browser activation meadow';
const changed = 'Replacement browser passphrase river';
async function mail(email, purpose) {
  for (let i = 0; i < 35; i++) {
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
        /http:\/\/localhost:\d+\/\S*#auth=(invitation|verify|reset)&token=[\w-]{43}/,
      )?.[0];
      if (
        link &&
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
    await login(
      admin,
      process.env.CMS_BOOTSTRAP_ADMIN_EMAIL,
      process.env.CMS_BOOTSTRAP_ADMIN_PASSWORD,
    );
    const key = await admin.locator('code').innerText();
    await request(admin, '/auth/me', 401);
    await admin
      .locator('input[name=code]')
      .fill(authenticator.clone({ epoch: Date.now() - 30000 }).generate(key));
    await admin.getByRole('button', { name: 'Verify code' }).click();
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
    const employee = 'browser-employee@example.test',
      patientEmail = 'browser-patient@example.test',
      newEmail = 'browser-new@example.test';
    const emp = await request(admin, '/operations/staff', 201, {
      email: employee,
      firstName: 'Synthetic',
      lastName: 'Employee',
      role: 'RECEPTIONIST',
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
    const user = await browser.newPage();
    await setPassword(
      user,
      await mail(employee, 'invitation'),
      password,
      'Account activated. Sign in to continue.',
    );
    await login(user, employee, 'Incorrect synthetic password', 401);
    await login(user, employee, password);
    await request(user, '/auth/me', 200);
    await request(user, '/operations/dashboard', 200);
    console.log(
      'PASS delivered employee invitation, activation, rejected wrong password, staff sign-in',
    );
    await signOut(user);
    await request(
      admin,
      '/operations/staff/' + emp.id,
      200,
      { email: newEmail, firstName: 'Synthetic', lastName: 'Employee' },
      'PATCH',
    );
    await user.goto(await mail(newEmail, 'verify'));
    await user
      .getByRole('button', { name: 'Verify email', exact: true })
      .click();
    await user.getByText('Email verified. Sign in to continue.').waitFor();
    await user.getByRole('button', { name: 'Forgot password?' }).click();
    await user.locator('input[name=email]').fill(newEmail);
    await user.getByRole('button', { name: 'Send link' }).click();
    await user
      .getByText('If the account is eligible, a link will arrive by email.')
      .waitFor();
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
    await signOut(user);
    console.log('PASS logout, session rejection, protected browser screen');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
