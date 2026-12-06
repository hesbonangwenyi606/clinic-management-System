import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PatientExportQuery } from './privacy.dto';

const maxTopLevelRecords = 40;
const maxRecordsPerVisit = 15;
const maxExportBytes = 2 * 1024 * 1024;

export function exportPatientSelect(range: PatientExportQuery) {
  const from = range.from ? new Date(range.from) : undefined;
  const before = range.before ? new Date(range.before) : undefined;
  if (
    (from && !Number.isFinite(from.getTime())) ||
    (before && !Number.isFinite(before.getTime())) ||
    (from && before && from >= before)
  ) {
    throw new BadRequestException('Enter a valid export date range.');
  }
  const window = { gte: from, lt: before };
  const orderBy = [{ createdAt: 'asc' }, { id: 'asc' }] as const;
  const topLevel = { orderBy: [...orderBy], take: maxTopLevelRecords + 1 };
  const nested = { orderBy: [...orderBy], take: maxRecordsPerVisit + 1 };

  return {
    patientNumber: true,
    firstName: true,
    lastName: true,
    dateOfBirth: true,
    age: true,
    gender: true,
    phone: true,
    email: true,
    address: true,
    allergies: true,
    medicalAlerts: true,
    appointments: {
      ...topLevel,
      where: { scheduledAt: window },
      select: { scheduledAt: true, reason: true, status: true },
    },
    visits: {
      ...topLevel,
      where: { createdAt: window },
      select: {
        visitNumber: true,
        status: true,
        type: true,
        reason: true,
        arrivedAt: true,
        labOrders: {
          ...nested,
          where: { status: 'RESULTED' },
          select: {
            testName: true,
            result: true,
            resultedAt: true,
            amendments: {
              ...nested,
              select: {
                text: true,
                reason: true,
                createdAt: true,
              },
            },
          },
        },
        prescriptions: {
          ...nested,
          select: {
            instructions: true,
            quantity: true,
            dispensedAt: true,
            stockItem: { select: { name: true } },
          },
        },
        invoices: {
          ...nested,
          select: {
            description: true,
            amountCents: true,
            createdAt: true,
            payments: {
              ...nested,
              select: {
                amountCents: true,
                method: true,
                reference: true,
                createdAt: true,
                reversal: { select: { createdAt: true } },
              },
            },
          },
        },
      },
    },
  } satisfies Prisma.PatientSelect;
}

type PatientExport = Prisma.PatientGetPayload<{
  select: ReturnType<typeof exportPatientSelect>;
}>;

export function encodePatientExport(
  patient: PatientExport,
  range: PatientExportQuery,
) {
  const topLevelLimit =
    patient.appointments.length > maxTopLevelRecords ||
    patient.visits.length > maxTopLevelRecords;
  const nestedLimit = patient.visits.some(
    (visit) =>
      visit.labOrders.length > maxRecordsPerVisit ||
      visit.prescriptions.length > maxRecordsPerVisit ||
      visit.invoices.length > maxRecordsPerVisit ||
      visit.labOrders.some(
        (lab) => lab.amendments.length > maxRecordsPerVisit,
      ) ||
      visit.invoices.some(
        (invoice) => invoice.payments.length > maxRecordsPerVisit,
      ),
  );
  if (topLevelLimit || nestedLimit) {
    throw new BadRequestException(
      'This copy exceeds its record limit. Narrow the date range or arrange a staff-assisted copy for oversized visits.',
    );
  }
  const json = JSON.stringify({
    generatedAt: new Date().toISOString(),
    scope: { from: range.from ?? null, before: range.before ?? null },
    patient,
  });
  if (Buffer.byteLength(json) > maxExportBytes) {
    throw new BadRequestException(
      'This copy exceeds its size limit. Narrow the date range.',
    );
  }
  return json;
}
