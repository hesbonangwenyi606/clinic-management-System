import { readFileSync, statSync } from 'node:fs';
import { isIP, isIPv4 } from 'node:net';
import { smtpConfiguration } from '../auth/account-email.service';
import { sessionIdleSeconds } from '../auth/session';
import { boundedInteger, redisConfiguration } from '../redis/redis-config';

const runtimeSecrets = [
  'DATABASE_URL',
  'CMS_REDIS_URL',
  'JWT_SECRET',
  'CMS_MFA_KEY',
  'CMS_AUTH_EMAIL_OUTBOX_KEY',
  'SMTP_HOST',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'CMS_METRICS_TOKEN',
];

export function loadSecretFiles(names = runtimeSecrets) {
  for (const name of names) {
    const file = process.env[name + '_FILE'];
    if (file === undefined) continue;
    if (process.env[name] !== undefined)
      throw new Error(`Set only one source for ${name}.`);
    try {
      const metadata = statSync(file);
      if (!metadata.isFile() || metadata.size > 8192 || metadata.mode & 0o077)
        throw new Error();
      const value = readFileSync(file, 'utf8').replace(/\r?\n$/, '');
      const optional = name === 'SMTP_USER' || name === 'SMTP_PASSWORD';
      if ((!value && !optional) || /[\x00\r\n]/.test(value)) throw new Error();
      process.env[name] = value;
    } catch {
      throw new Error(`Cannot read a protected secret file for ${name}.`);
    }
  }
}

function validUrl(value: string | undefined, name: string) {
  try {
    return new URL(value ?? '');
  } catch {
    throw new Error(`${name} must be a valid URL.`);
  }
}

function strongSecret(value: string | undefined) {
  return Boolean(
    value &&
    Buffer.byteLength(value) >= 32 &&
    new Set(value).size >= 12 &&
    !/example|changeme|replace[-_ ]?me|placeholder|synthetic|password/i.test(
      value,
    ),
  );
}

function validCredential(value: string) {
  try {
    return strongSecret(decodeURIComponent(value));
  } catch {
    return false;
  }
}

function requireFile(name: string) {
  if (!process.env[name + '_FILE'])
    throw new Error(`${name}_FILE is required in production.`);
}

function validateProductionSmtpHost(host: string) {
  const name = host.toLowerCase().replace(/\.$/, '');
  const address = isIP(name);
  const hostnamePattern =
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  const error = new Error(
    'Production email requires a valid, non-capture SMTP host.',
  );
  if (!address && !hostnamePattern.test(name)) throw error;
  let normalized: string;
  try {
    normalized = new URL(`http://${address === 6 ? `[${name}]` : name}`)
      .hostname;
  } catch {
    throw error;
  }
  if (
    /^(?:mailpit|mailhog|localhost)(?:\.|$)/.test(normalized) ||
    normalized.endsWith('.localhost') ||
    /^(?:127\.|0\.0\.0\.0$)/.test(normalized) ||
    /^\[(?:::|::1|::ffff:7f[\da-f]{2}:[\da-f]{1,4})\]$/.test(normalized)
  )
    throw error;
}

export function validateProductionEnvironment(kind: 'api' | 'worker') {
  if (process.env.NODE_ENV !== 'production') return;
  if (
    Object.keys(process.env).some(
      (key) =>
        key.startsWith('CMS_TEST_') ||
        key.startsWith('CMS_BENCH_') ||
        key.startsWith('CMS_BOOTSTRAP_') ||
        (key.startsWith('MPESA_') && key !== 'MPESA_ENVIRONMENT'),
    ) ||
    process.env.SMTP_LOCAL_CAPTURE === 'true' ||
    process.env.MPESA_ENVIRONMENT !== 'disabled'
  )
    throw new Error(
      'Production requires test settings absent and M-Pesa disabled.',
    );

  if (process.env.CMS_BACKGROUND_JOBS !== 'true')
    throw new Error('Production requires CMS_BACKGROUND_JOBS=true.');
  const origin = validUrl(process.env.APP_PUBLIC_URL, 'APP_PUBLIC_URL');
  if (
    origin.protocol !== 'https:' ||
    origin.origin !== process.env.APP_PUBLIC_URL ||
    origin.origin !== process.env.CMS_WEB_ORIGIN ||
    !origin.hostname.includes('.') ||
    origin.hostname.endsWith('.localhost') ||
    isIP(origin.hostname.replace(/^\[|\]$/g, ''))
  )
    throw new Error(
      'Set APP_PUBLIC_URL and CMS_WEB_ORIGIN to the same HTTPS hostname origin.',
    );
  if (kind === 'api' && process.env.CMS_TRUST_PROXY_HOPS !== '1')
    throw new Error('Production API requires exactly one trusted proxy hop.');
  if (kind === 'api' && !isIPv4(process.env.CMS_TRUST_PROXY_ADDRESS ?? ''))
    throw new Error(
      'CMS_TRUST_PROXY_ADDRESS must identify the production Nginx IPv4 peer.',
    );

  const role = kind === 'api' ? 'cms_api' : 'cms_worker';
  const database = validUrl(process.env.DATABASE_URL, 'DATABASE_URL');
  const databaseName = database.pathname.slice(1);
  const parameterNames = [...database.searchParams.keys()];
  if (
    !['postgresql:', 'postgres:'].includes(database.protocol) ||
    !database.hostname ||
    database.username !== role ||
    database.hash ||
    !/^[a-z][a-z0-9_]*$/.test(databaseName) ||
    databaseName !== process.env.CMS_EXPECTED_DATABASE ||
    databaseName.endsWith('_test') ||
    new Set(parameterNames).size !== parameterNames.length ||
    parameterNames.some(
      (key) => !['schema', 'sslmode', 'connect_timeout'].includes(key),
    ) ||
    (database.searchParams.has('schema') &&
      database.searchParams.get('schema') !== 'public') ||
    !validCredential(database.password)
  )
    throw new Error(
      `DATABASE_URL must target the production database as ${role}.`,
    );
  requireFile('DATABASE_URL');
  if (process.env.CMS_METRICS_TOKEN !== undefined) {
    requireFile('CMS_METRICS_TOKEN');
    if (!strongSecret(process.env.CMS_METRICS_TOKEN))
      throw new Error(
        'CMS_METRICS_TOKEN has an invalid production credential.',
      );
  }

  const redis = redisConfiguration();
  if (!redis || !validCredential(new URL(redis.uri).password))
    throw new Error(
      'Production requires Redis authentication and a namespace.',
    );
  requireFile('CMS_REDIS_URL');

  const keys = ['CMS_AUTH_EMAIL_OUTBOX_KEY'];
  if (kind === 'api') keys.push('JWT_SECRET', 'CMS_MFA_KEY');
  const values = keys.map((name) => {
    requireFile(name);
    const value = process.env[name];
    if (
      !strongSecret(value) ||
      (name !== 'JWT_SECRET' && !/^[0-9a-f]{64}$/i.test(value!))
    )
      throw new Error(`${name} has an invalid production key format.`);
    return value!;
  });
  if (
    new Set(values.map((value) => value.toLowerCase())).size !== values.length
  )
    throw new Error(
      'Production signing and encryption keys must be independent.',
    );

  const mail = smtpConfiguration();
  if (!mail)
    throw new Error('Production SMTP and sender configuration are required.');
  validateProductionSmtpHost(mail.options.host);
  if (
    process.env.SMTP_SECURE &&
    !['true', 'false'].includes(process.env.SMTP_SECURE)
  )
    throw new Error('SMTP_SECURE must be true or false.');
  for (const name of ['SMTP_USER', 'SMTP_PASSWORD'])
    if (process.env[name]) requireFile(name);
  if (
    process.env.SMTP_PASSWORD &&
    /^(password|changeme|example|placeholder)$/i.test(process.env.SMTP_PASSWORD)
  )
    throw new Error(
      'SMTP_PASSWORD does not meet the production credential policy.',
    );

  sessionIdleSeconds();
  boundedInteger('CMS_REDIS_CONNECT_TIMEOUT_MS', 1000, 100, 5000);
  boundedInteger('CMS_REDIS_COMMAND_TIMEOUT_MS', 500, 100, 3000);
  boundedInteger('CMS_DB_POOL_TIMEOUT_SECONDS', 5, 1, 30);
  boundedInteger(
    kind === 'api' ? 'CMS_DB_POOL_SIZE' : 'CMS_WORKER_DB_POOL_SIZE',
    kind === 'api' ? 8 : 4,
    1,
    32,
  );
  if (kind === 'worker') {
    boundedInteger('CMS_WORKER_CONCURRENCY', 2, 1, 8);
    boundedInteger('CMS_EMAIL_SWEEP_MS', 2000, 1000, 60_000);
    boundedInteger('CMS_PAYMENT_SWEEP_MS', 15_000, 5000, 120_000);
  }
}
