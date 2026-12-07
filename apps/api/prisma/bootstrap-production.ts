import { readFileSync } from 'node:fs';
import { Prisma, PrismaClient, UserRole } from '@prisma/client';
import { isEmail } from 'class-validator';
import { hashPassword, validateNewPassword } from '../src/auth/password-policy';

const {
  migrationTarget,
  verifyMigrationIdentity,
} = require('../scripts/migrate-production.cjs');

async function main() {
  const { url, database } = migrationTarget();
  await verifyMigrationIdentity(url, database);
  const email = readFileSync(
    process.env.CMS_BOOTSTRAP_ADMIN_EMAIL_FILE ?? '',
    'utf8',
  )
    .trim()
    .toLowerCase();
  const password = readFileSync(
    process.env.CMS_BOOTSTRAP_ADMIN_PASSWORD_FILE ?? '',
    'utf8',
  ).replace(/\r?\n$/, '');
  if (!isEmail(email) || email.length > 254)
    throw new Error(
      'Set a valid email in the administrator bootstrap email file.',
    );
  validateNewPassword(password);
  const passwordHash = await hashPassword(password);
  const prisma = new PrismaClient({ datasourceUrl: url.toString() });
  try {
    await prisma.$transaction(
      async (tx) => {
        if (await tx.user.count())
          throw new Error(
            'An initial administrator may only be created before any accounts exist.',
          );
        await tx.user.create({
          data: {
            email,
            passwordHash,
            firstName: 'Clinic',
            lastName: 'Administrator',
            role: UserRole.SUPER_ADMIN,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    console.log(
      'Initial administrator created. Complete privileged MFA on first sign-in.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch(() => {
  console.error(
    'Administrator bootstrap failed. Verify the one-time files, database identity and empty account table.',
  );
  process.exitCode = 1;
});
