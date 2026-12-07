import { AuthEmailOutbox, Prisma } from '@prisma/client';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import { requestCorrelation } from '../prisma/audit-event';

export const backgroundEmailEnabled = () =>
  process.env.CMS_BACKGROUND_JOBS === 'true';

export function accountEmailKey() {
  const key = process.env.CMS_AUTH_EMAIL_OUTBOX_KEY;
  if (!key || !/^[\da-f]{64}$/i.test(key))
    throw new Error(
      'CMS_AUTH_EMAIL_OUTBOX_KEY must be a 32-byte hexadecimal key.',
    );
  return Buffer.from(key, 'hex');
}

type Envelope = { email: string; token?: string };
const aad = (id: string) => Buffer.from(`cms:auth-email:v1:${id}`);

export async function writeEmailWork(
  db: Prisma.TransactionClient,
  work: Pick<AuthEmailOutbox, 'kind' | 'expiresAt' | 'purpose' | 'userId'>,
  payload: Envelope,
) {
  const id = randomUUID();
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', accountEmailKey(), nonce);
  cipher.setAAD(aad(id));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  await db.authEmailOutbox.createMany({
    data: {
      ...work,
      id,
      correlationId: requestCorrelation.getStore(),
      sealed: Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString(
        'base64url',
      ),
    },
  });
}

export function readEmailWork(id: string, sealed: string): Envelope {
  const packet = Buffer.from(sealed, 'base64url');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    accountEmailKey(),
    packet.subarray(0, 12),
  );
  decipher.setAAD(aad(id));
  decipher.setAuthTag(packet.subarray(12, 28));
  const payload = Buffer.concat([
    decipher.update(packet.subarray(28)),
    decipher.final(),
  ]);
  return JSON.parse(payload.toString('utf8')) as Envelope;
}
