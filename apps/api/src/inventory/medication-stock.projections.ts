import { Prisma } from '@prisma/client';

export const prescriptionSelect = {
  id: true,
  visitId: true,
  stockItemId: true,
  quantity: true,
  instructions: true,
  dispensedAt: true,
  createdAt: true,
} satisfies Prisma.PrescriptionSelect;
