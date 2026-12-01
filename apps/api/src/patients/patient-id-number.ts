import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export function normalizePatientIdNumber(value?: string | null) {
  return value?.trim().toUpperCase() || null;
}

export function duplicatePatientIdNumber() {
  return new ConflictException('This ID Number already belongs to a patient. Find the existing patient record.');
}

export function handlePatientIdNumberConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' &&
      Array.isArray(error.meta?.target) && error.meta.target.includes('idNumber')) {
    throw duplicatePatientIdNumber();
  }
  throw error;
}
