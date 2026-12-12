const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { chmodSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const {
  loadSecretFiles,
  validateProductionEnvironment,
} = require('../dist/config/runtime-environment');

const randomKey = () => randomBytes(32).toString('hex');

function isolatedEnvironment(t, values) {
  const previous = process.env;
  process.env = { ...values };
  t.after(() => {
    process.env = previous;
  });
}

function production(kind) {
  const role = kind === 'api' ? 'cms_api' : 'cms_worker';
  const values = {
    NODE_ENV: 'production',
    CMS_BACKGROUND_JOBS: 'true',
    MPESA_ENVIRONMENT: 'disabled',
    APP_PUBLIC_URL: 'https://clinic.example.test',
    CMS_WEB_ORIGIN: 'https://clinic.example.test',
    CMS_TRUST_PROXY_HOPS: '1',
    CMS_TRUST_PROXY_ADDRESS: '172.26.11.2',
    CMS_EXPECTED_DATABASE: 'clinic',
    DATABASE_URL: `postgresql://${role}:${randomKey()}@db/clinic?schema=public`,
    CMS_REDIS_URL: `redis://:${randomKey()}@redis/0`,
    CMS_REDIS_NAMESPACE: 'clinic-production',
    CMS_AUTH_EMAIL_OUTBOX_KEY: randomKey(),
    CMS_METRICS_TOKEN: randomKey(),
    SMTP_HOST: 'smtp.example.test',
    SMTP_FROM: 'no-reply@example.test',
  };
  if (kind === 'api') {
    values.JWT_SECRET = randomKey();
    values.CMS_MFA_KEY = randomKey();
  }
  for (const name of Object.keys(values))
    if (
      name.endsWith('_KEY') ||
      ['DATABASE_URL', 'CMS_REDIS_URL', 'JWT_SECRET'].includes(name)
    )
      values[name + '_FILE'] = '/run/secrets/' + name.toLowerCase();
  values.CMS_METRICS_TOKEN_FILE = '/run/secrets/cms_metrics_token';
  return values;
}

test('protected runtime files load with a single terminal newline and reject duplicate sources', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cms11-secret-test-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const file = join(directory, 'jwt_secret');
  const secret = randomKey();
  writeFileSync(file, secret + '\n', { mode: 0o600 });
  isolatedEnvironment(t, { JWT_SECRET_FILE: file });
  loadSecretFiles(['JWT_SECRET']);
  assert.ok(process.env.JWT_SECRET === secret);
  assert.throws(() => loadSecretFiles(['JWT_SECRET']), /only one source/);
});

test('unreadable or broadly readable secret files are rejected without filenames or values', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cms11-secret-test-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const file = join(directory, 'jwt_secret');
  writeFileSync(file, randomKey(), { mode: 0o600 });
  chmodSync(file, 0o644);
  isolatedEnvironment(t, { JWT_SECRET_FILE: file });
  assert.throws(() => loadSecretFiles(['JWT_SECRET']), {
    message: 'Cannot read a protected secret file for JWT_SECRET.',
  });
});

test('production accepts distinct API and worker configurations before dependency startup', (t) => {
  isolatedEnvironment(t, production('api'));
  validateProductionEnvironment('api');
  assert.throws(() => validateProductionEnvironment('worker'), /cms_worker/);
  process.env = production('worker');
  validateProductionEnvironment('worker');
});

test('production startup rejects unsafe deployment configuration with sanitized errors', (t) => {
  const good = production('api');
  isolatedEnvironment(t, good);
  const cases = [
    [{ CMS_TEST_DATABASE: 'true' }, /test settings/],
    [{ CMS_TEST_DARAJA_FIXTURE_URL: 'http://fixture' }, /test settings/],
    [{ SMTP_LOCAL_CAPTURE: 'true' }, /test settings/],
    [{ MPESA_ENVIRONMENT: 'sandbox' }, /M-Pesa disabled/],
    [{ MPESA_SHORTCODE: '174379' }, /M-Pesa disabled/],
    [
      { CMS_BOOTSTRAP_ADMIN_EMAIL_FILE: '/run/secrets/bootstrap_email' },
      /test settings/,
    ],
    [{ CMS_BACKGROUND_JOBS: 'false' }, /CMS_BACKGROUND_JOBS/],
    [{ APP_PUBLIC_URL: 'http://clinic.example.test' }, /HTTPS hostname/],
    [{ CMS_WEB_ORIGIN: 'https://another.example.test' }, /same HTTPS/],
    [
      { APP_PUBLIC_URL: 'postgresql://sensitive:password@/' },
      /^APP_PUBLIC_URL must/,
    ],
    [{ CMS_TRUST_PROXY_HOPS: '2' }, /one trusted proxy/],
    [
      { DATABASE_URL: good.DATABASE_URL.replace('cms_api', 'cms_migrator') },
      /cms_api/,
    ],
    [
      { DATABASE_URL: good.DATABASE_URL.replace('/clinic?', '/clinic_test?') },
      /production database/,
    ],
    [
      { DATABASE_URL: good.DATABASE_URL + '&options=unsafe' },
      /production database/,
    ],
    [
      { DATABASE_URL: good.DATABASE_URL + '&schema=elsewhere' },
      /production database/,
    ],
    [{ CMS_REDIS_URL: 'redis://redis/0' }, /Redis authentication/],
    [{ CMS_REDIS_NAMESPACE: '../unsafe' }, /environment identifier/],
    [{ JWT_SECRET: 'replace-me'.repeat(8) }, /invalid production key/],
    [{ CMS_MFA_KEY: good.CMS_AUTH_EMAIL_OUTBOX_KEY }, /independent/],
    [{ CMS_AUTH_EMAIL_OUTBOX_KEY_FILE: '' }, /_FILE is required/],
    [{ SMTP_HOST: 'mailpit' }, /non-capture SMTP/],
    [{ SMTP_HOST: 'mailpit.internal' }, /non-capture SMTP/],
    [{ SMTP_HOST: '127.0.0.2' }, /non-capture SMTP/],
    [{ SMTP_HOST: '0177.1' }, /non-capture SMTP/],
    [{ SMTP_HOST: '::ffff:127.0.0.1' }, /non-capture SMTP/],
    [{ SMTP_HOST: 'fe80::1%private-interface' }, /non-capture SMTP/],
    [{ CMS_DB_POOL_SIZE: '40' }, /CMS_DB_POOL_SIZE/],
    [{ CMS_SESSION_IDLE_MINUTES: '1' }, /CMS_SESSION_IDLE_MINUTES/],
  ];
  for (const [overrides, message] of cases) {
    process.env = { ...good, ...overrides };
    assert.throws(() => validateProductionEnvironment('api'), { message });
  }
});
