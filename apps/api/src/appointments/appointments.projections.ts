import { Prisma } from '@prisma/client';

export const appointmentSelect = {
  id: true,
  patientId: true,
  scheduledAt: true,
  reason: true,
  status: true,
} satisfies Prisma.AppointmentSelect;
