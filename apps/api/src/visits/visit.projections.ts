import { Prisma } from '@prisma/client';

export const visitSummarySelect = {
  id: true,
  visitNumber: true,
  type: true,
  status: true,
  arrivedAt: true,
} satisfies Prisma.VisitSelect;

export const patientIdentitySelect = {
  patientNumber: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.PatientSelect;
