'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

async function main() {
  const database = new URL(process.env.DATABASE_URL ?? '');
  if (
    process.env.CMS_TEST_DATABASE !== 'true' ||
    process.env.NODE_ENV !== 'test' ||
    process.env.MPESA_ENVIRONMENT !== 'disabled' ||
    process.env.CMS_BACKGROUND_JOBS !== 'false' ||
    Object.keys(process.env).some(
      (name) => name.startsWith('SMTP_') || name.startsWith('CMS_REDIS_'),
    ) ||
    database.username !== 'cms_api' ||
    database.hostname !== '127.0.0.1' ||
    database.pathname !== '/cms13_recovery_target_test'
  )
    throw new Error(
      'The synthetic restricted restore smoke environment is required.',
    );

  const api = path.resolve(__dirname, '../../apps/api');
  const apiRequire = createRequire(path.join(api, 'package.json'));
  apiRequire('reflect-metadata');
  const { NestFactory } = apiRequire('@nestjs/core');
  const { authenticator } = apiRequire('otplib');
  const { AppModule } = require(path.join(api, 'dist/app.module'));
  const { configureApp } = require(path.join(api, 'dist/app.setup'));
  const origin = process.env.CMS_WEB_ORIGIN;
  const app = configureApp(
    await NestFactory.create(AppModule, { abortOnError: false, logger: false }),
  );
  try {
    await app.listen(0, '127.0.0.1');
    const base = (await app.getUrl()) + '/api/v1';
    const request = (route, options) =>
      fetch(base + route, { ...options, signal: AbortSignal.timeout(4000) });
    const post = (route, data) =>
      request(route, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
    const ready = await request('/health/ready');
    assert.equal(ready.status, 200, 'readiness');
    const login = await post('/auth/login', {
      email: 'recovery@example.invalid',
      password: process.env.CMS_RECOVERY_TEST_PASSWORD,
    });
    assert.equal(login.status, 201, 'password authentication');
    const { challenge, setupKey } = await login.json();
    assert(
      typeof challenge === 'string' && !setupKey,
      'restored MFA enrollment',
    );
    const authenticated = await post('/auth/mfa', {
      challenge,
      code: authenticator.generate('SYNTHETICMFASENTINEL'),
    });
    assert.equal(authenticated.status, 201, 'restored MFA authentication');
    const cookie = authenticated.headers.get('set-cookie')?.split(';')[0];
    assert(cookie?.startsWith('cms_session='), 'authenticated session');
    const get = async (route) => {
      const response = await request(route, { headers: { Cookie: cookie } });
      assert.equal(response.status, 200, route);
      return response.json();
    };
    const fixture = (n) =>
      '70000000-0000-4000-8000-' + String(n).padStart(12, '0');
    const checks = [
      ['/patients', fixture(2)],
      [`/visits/${fixture(3)}/history`, 'Synthetic visit history'],
      ['/operations/care', 'Synthetic clinical note'],
      ['/operations/labs', 'Synthetic laboratory result'],
      ['/operations/prescriptions', 'Synthetic instructions'],
      ['/workflows/admissions', fixture(16)],
      ['/operations/invoices', fixture(11)],
      [`/operations/audit-events/${fixture(18)}`, 'RECOVERY_TEST'],
      [`/privacy/patients/${fixture(2)}/requests`, fixture(19)],
      [`/mpesa/reconciliation/${fixture(20)}`, fixture(20)],
    ];
    for (const [route, sentinel] of checks)
      assert(JSON.stringify(await get(route)).includes(sentinel), route);
    const report = await get('/operations/reports');
    assert.equal(report.billedCents, 18000, 'restored billed total');
    assert.equal(report.netRecordedCents, 7000, 'restored net recorded total');
    console.log(
      'Restored API passed password and MFA sign-in, clinical, financial, audit, privacy and reconciliation reads.',
    );
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  const operation =
    error instanceof assert.AssertionError
      ? error.message
      : 'startup or request failed';
  console.error(`Restored API smoke failed: ${operation}`);
  process.exitCode = 1;
});
