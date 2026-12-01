import { BadRequestException } from '@nestjs/common';

export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_CASE_PATTERN = /(?=[\s\S]*[A-Z])(?=[\s\S]*[a-z])/;
export const PASSWORD_CASE_MESSAGE = 'Use at least one uppercase letter and one lowercase letter.';

export function validateNewPassword(password: string): void {
  if (password.length < PASSWORD_MIN_LENGTH || Buffer.byteLength(password) > 72 || !PASSWORD_CASE_PATTERN.test(password)) {
    throw new BadRequestException(`Use at least six characters and at most 72 UTF-8 bytes. ${PASSWORD_CASE_MESSAGE}`);
  }
}
