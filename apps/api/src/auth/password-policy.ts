import { BadRequestException } from '@nestjs/common';
import { compare } from 'bcryptjs';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { commonPasswords } from './common-passwords';

export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 128;
const derive = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  length: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;
const settings = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const normalize = (value: string) => value.normalize('NFC');

export function validateNewPassword(password: string) {
  const normalized = normalize(password);
  const length = [...normalized].length;
  if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_LENGTH)
    throw new BadRequestException('Use 15 to 128 characters.');
  if (
    !normalized.trim() ||
    commonPasswords.has(normalized.toLowerCase().trim()) ||
    /^(.)\1+$/su.test(normalized)
  )
    throw new BadRequestException('Choose a password that is less common.');
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(normalize(password), salt, 32, settings);
  return `scrypt-v1:${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored?: string) {
  if (stored?.startsWith('$2')) {
    // Legacy bcrypt hashes were issued only for inputs of at most 72 bytes.
    return Buffer.byteLength(password) <= 72 && compare(password, stored);
  }
  const match = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(stored ?? '');
  const key = await derive(
    normalize(password),
    Buffer.from(match?.[1] ?? '0'.repeat(32), 'hex'),
    32,
    settings,
  );
  return !!match && timingSafeEqual(key, Buffer.from(match[2], 'hex'));
}
