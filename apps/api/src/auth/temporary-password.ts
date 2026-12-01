import { SetMetadata } from '@nestjs/common';
import { randomInt } from 'node:crypto';

export const ALLOW_TEMPORARY_PASSWORD = 'allowTemporaryPassword';
export const AllowTemporaryPassword = () => SetMetadata(ALLOW_TEMPORARY_PASSWORD, true);
export const TEMPORARY_PASSWORD_MAX_FAILURES = 5;

export function createTemporaryPassword() {
  return {
    password: String(randomInt(1_000_000)).padStart(6, '0'),
    temporaryPasswordExpiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
  };
}
