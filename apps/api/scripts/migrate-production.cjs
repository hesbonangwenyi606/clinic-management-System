'use strict';

const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { spawnSync } = require('node:child_process');
const { PrismaClient } = require('@prisma/client');

function migrationTarget() {
  const database = process.env.CMS_EXPECTED_DATABASE;
  if (
    !/^[a-z][a-z0-9_]{0,62}$/.test(database ?? '') ||
    ['postgres', 'template0', 'template1'].includes(database) ||
    database.endsWith('_test') !== (process.env.CMS_TEST_DATABASE === 'true')
  )
    throw new Error(
      'Set CMS_EXPECTED_DATABASE to the dedicated clinic database.',
    );

  let url;
  try {
    url = new URL(readFileSync(process.env.DATABASE_URL_FILE, 'utf8').trim());
  } catch {
    throw new Error('DATABASE_URL_FILE must contain a PostgreSQL URL.');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.username !== 'cms_migrator' ||
    !/^[a-f0-9]{64,128}$/.test(url.password) ||
    !url.hostname ||
    url.pathname !== '/' + database ||
    url.hash ||
    [...url.searchParams].some(
      ([key, value]) => key !== 'schema' || value !== 'public',
    )
  )
    throw new Error(
      'Expected a cms_migrator URL for the dedicated public schema.',
    );
  return { url, database };
}

async function verifyMigrationIdentity(url, expectedDatabase) {
  const prisma = new PrismaClient({ datasourceUrl: url.toString() });
  try {
    const [identity] = await prisma.$queryRaw`
      SELECT current_database()::text AS database,
             session_user::text AS login,
             current_user::text AS role
    `;
    if (
      identity.database !== expectedDatabase ||
      identity.login !== 'cms_migrator' ||
      identity.role !== 'cms_schema_owner'
    )
      throw new Error(
        'The migration login must assume the dedicated schema owner.',
      );
  } catch {
    throw new Error(
      'Unable to verify migration database and identity. Verify provisioning and connectivity.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

function checkedCommand(step, command, args, options) {
  const result = spawnSync(command, args, {
    ...options,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    const prismaCode = result.stderr?.match(/\bP\d{4}\b/)?.[0];
    const reason =
      prismaCode ??
      result.error?.code ??
      result.signal ??
      'exit ' + result.status;
    throw new Error(
      `${step} failed (${reason}). Inspect migration status with the restricted migration identity.`,
    );
  }
}

async function main() {
  const { url, database } = migrationTarget();
  await verifyMigrationIdentity(url, database);
  const api = resolve(__dirname, '..');
  const cli = resolve(
    require.resolve('prisma/package.json'),
    '..',
    'build',
    'index.js',
  );
  checkedCommand(
    'Prisma migration',
    process.execPath,
    [cli, 'migrate', 'deploy'],
    {
      cwd: api,
      env: { ...process.env, DATABASE_URL: url.toString() },
    },
  );
  checkedCommand(
    'Runtime privilege application',
    'psql',
    [
      '--no-psqlrc',
      '--no-password',
      '--quiet',
      '--set',
      'ON_ERROR_STOP=1',
      '--file',
      resolve(api, 'prisma/production-grants.sql'),
    ],
    {
      env: {
        PATH: process.env.PATH,
        PGHOST: url.hostname,
        PGPORT: url.port || '5432',
        PGUSER: url.username,
        PGPASSWORD: url.password,
        PGDATABASE: database,
      },
    },
  );
  console.log('Database migrations and explicit runtime grants applied.');
}

if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });

module.exports = { migrationTarget, verifyMigrationIdentity };
