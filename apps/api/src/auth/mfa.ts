import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { authenticator } from 'otplib';
import { assignedRoles, AuthenticatedUser } from './auth.types';

export function privileged(
  user: Pick<AuthenticatedUser, 'role' | 'additionalRoles'>,
) {
  return assignedRoles(user).some(
    (role) => role === 'SUPER_ADMIN' || role === 'CLINIC_ADMIN',
  );
}

function encryptionKey() {
  const key = process.env.CMS_MFA_KEY;
  if (!key || !/^[a-f\d]{64}$/i.test(key))
    throw Error(
      'CMS_MFA_KEY must be a dedicated random 32-byte hexadecimal key.',
    );
  return Buffer.from(key, 'hex');
}

export function sealSecret(id: string, secret: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  cipher.setAAD(Buffer.from(id));
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString(
    'base64url',
  );
}

export function openSecret(id: string, sealed: string) {
  const data = Buffer.from(sealed, 'base64url');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    encryptionKey(),
    data.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(id));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([
    decipher.update(data.subarray(28)),
    decipher.final(),
  ]).toString();
}

export function newTotpSecret() {
  return authenticator.generateSecret(20);
}

export function acceptedTotpStep(
  secret: string,
  code: string,
  now = Date.now(),
) {
  if (!/^\d{6}$/.test(code)) return null;
  const delta = authenticator
    .clone({ epoch: now, step: 30, window: 1 })
    .checkDelta(code, secret);
  return delta === null ? null : Math.floor(now / 30_000) + delta;
}
