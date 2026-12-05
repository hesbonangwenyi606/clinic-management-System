import { Prisma } from '@prisma/client';

export const amendmentSelect = {
  id: true,
  text: true,
  reason: true,
  createdAt: true,
} satisfies Prisma.RecordAmendmentSelect;

export const careEntrySelect = {
  id: true,
  visitId: true,
  department: true,
  summary: true,
  details: true,
  createdAt: true,
} satisfies Prisma.CareEntrySelect;

export const labOrderSelect = {
  id: true,
  visitId: true,
  testName: true,
  status: true,
  result: true,
  resultedAt: true,
  createdAt: true,
} satisfies Prisma.LabOrderSelect;
