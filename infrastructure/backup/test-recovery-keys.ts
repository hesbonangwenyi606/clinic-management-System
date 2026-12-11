import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  readEmailWork,
  writeEmailWork,
} from '../../apps/api/src/auth/account-email-outbox';
import { openSecret, sealSecret } from '../../apps/api/src/auth/mfa';
import { hashPassword } from '../../apps/api/src/auth/password-policy';

const userId = '70000000-0000-4000-8000-000000000001';
const syntheticSecret = 'SYNTHETICMFASENTINEL';
const syntheticRecipient = {
  email: 'synthetic@example.invalid',
  token: 'synthetic-token-sentinel',
};

function psql(sql: string) {
  const result = spawnSync('psql', ['-XwqAt', '-v', 'ON_ERROR_STOP=1'], {
    input: sql,
    encoding: 'utf8',
  });
  if (result.status !== 0)
    throw new Error('Synthetic recovery key database operation failed.');
  return result.stdout.trim();
}

async function main() {
  if (
    process.env.CMS_TEST_DATABASE !== 'true' ||
    process.env.PGHOST !== '127.0.0.1' ||
    !/^cms13_recovery_(source|target)_test$/.test(process.env.PGDATABASE ?? '')
  )
    throw new Error('The isolated recovery test database is required.');
  const mode = process.argv[2];
  if (mode === 'seed') {
    const fixturePassword = process.env.CMS_RECOVERY_TEST_PASSWORD;
    assert(fixturePassword && /^[a-f0-9]{64}$/.test(fixturePassword));
    const passwordHash = await hashPassword(fixturePassword);
    const sealed = sealSecret(userId, syntheticSecret);
    await writeEmailWork(
      {
        authEmailOutbox: {
          createMany({ data }) {
            psql(`INSERT INTO "AuthEmailOutbox" (id, kind, purpose, "userId", sealed, "expiresAt")
            VALUES ('${data.id}', 'LINK', 'VERIFY', '${userId}', '${data.sealed}', NOW()+interval '1 day');`);
          },
        },
      } as Parameters<typeof writeEmailWork>[0],
      {
        kind: 'LINK',
        purpose: 'VERIFY',
        userId,
        expiresAt: new Date(),
      },
      syntheticRecipient,
    );
    psql(
      `UPDATE "User" SET "mfaSecret" = '${sealed}', "mfaEnrolledAt" = now(), "passwordHash" = '${passwordHash}' WHERE id = '${userId}';`,
    );
  } else if (mode === 'check') {
    const mfa = psql(`SELECT "mfaSecret" FROM "User" WHERE id = '${userId}';`);
    const [id, email] = psql(
      `SELECT id, sealed FROM "AuthEmailOutbox" WHERE "userId" = '${userId}';`,
    ).split('|');
    assert.equal(openSecret(userId, mfa), syntheticSecret);
    assert.deepEqual(readEmailWork(id, email), syntheticRecipient);
    process.env.CMS_MFA_KEY = '01'.repeat(32);
    process.env.CMS_AUTH_EMAIL_OUTBOX_KEY = '02'.repeat(32);
    assert.throws(() => openSecret(userId, mfa));
    assert.throws(() => readEmailWork(id, email));
    console.log(
      'Application MFA and outbox envelopes reopened with their original keys and rejected wrong keys.',
    );
  } else throw new Error('Choose seed or check.');
}

void main().catch(() => {
  console.error('Synthetic recovery key check failed.');
  process.exitCode = 1;
});
