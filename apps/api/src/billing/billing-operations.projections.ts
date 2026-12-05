import { Prisma } from '@prisma/client';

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
