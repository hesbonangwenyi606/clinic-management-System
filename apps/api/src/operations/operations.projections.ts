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

export const prescriptionSelect = {
  id: true,
  visitId: true,
  stockItemId: true,
  quantity: true,
  instructions: true,
  dispensedAt: true,
  createdAt: true,
} satisfies Prisma.PrescriptionSelect;

export const invoiceSelect = {
  id: true,
  visitId: true,
  description: true,
  amountCents: true,
  createdAt: true,
} satisfies Prisma.InvoiceSelect;

export const paymentSelect = {
  id: true,
  invoiceId: true,
  amountCents: true,
  method: true,
  reference: true,
  createdAt: true,
} satisfies Prisma.PaymentSelect;

export const paymentReversalSelect = {
  id: true,
  paymentId: true,
  reason: true,
  createdAt: true,
} satisfies Prisma.PaymentReversalSelect;

export const appointmentSelect = {
  id: true,
  patientId: true,
  scheduledAt: true,
  reason: true,
  status: true,
} satisfies Prisma.AppointmentSelect;
