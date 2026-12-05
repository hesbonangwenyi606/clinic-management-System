import { SetMetadata } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

export const ALLOW_TEMPORARY_PASSWORD = 'allowTemporaryPassword';
export const AllowTemporaryPassword = () =>
  SetMetadata(ALLOW_TEMPORARY_PASSWORD, true);
export const TEMPORARY_PASSWORD_MAX_FAILURES = 5;

export function createTemporaryPassword() {
  return {
    password: randomBytes(24).toString('base64url'),
    temporaryPasswordExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
  };
}
