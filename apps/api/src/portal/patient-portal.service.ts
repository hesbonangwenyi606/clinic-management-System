import { auditContext } from '../prisma/audit-event';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PatientPortalService {
  constructor(private readonly db: PrismaService) {}
  async portal(user: AuthenticatedUser) {
    if (user.role !== 'PATIENT')
      throw new ForbiddenException('Patient access is required.');
    const account = await this.db.user.findUnique({
      where: {
        id: user.sub,
        active: true,
        role: 'PATIENT',
        sessionVersion: user.sessionVersion,
      },
      select: { patientId: true },
    });
    if (!account?.patientId)
      throw new NotFoundException(
        'No patient record is linked to this account.',
      );
    const ownedPatient = {
      archivedAt: null,
      portalAccount: {
        is: {
          id: user.sub,
          active: true,
          role: 'PATIENT',
          sessionVersion: user.sessionVersion,
        },
      },
    } satisfies Prisma.PatientWhereInput;
    const [record, nextAppointment] = await Promise.all([
      this.db.patient.findUnique({
        where: { id: account.patientId, ...ownedPatient },
        select: {
          patientNumber: true,
          firstName: true,
          lastName: true,
          allergies: true,
          medicalAlerts: true,
          appointments: {
            orderBy: { scheduledAt: 'desc' },
            take: 100,
            select: { id: true, scheduledAt: true, reason: true, status: true },
          },
          visits: {
            orderBy: { createdAt: 'desc' },
            take: 100,
            select: {
              id: true,
              visitNumber: true,
              status: true,
              reason: true,
              arrivedAt: true,
              labOrders: {
                where: { status: 'RESULTED' },
                select: {
                  id: true,
                  testName: true,
                  result: true,
                  resultedAt: true,
                  amendments: {
                    orderBy: { createdAt: 'asc' },
                    select: {
                      id: true,
                      text: true,
                      reason: true,
                      createdAt: true,
                    },
                  },
                },
              },
              prescriptions: {
                select: {
                  id: true,
                  instructions: true,
                  quantity: true,
                  dispensedAt: true,
                  stockItem: { select: { name: true } },
                },
              },
              invoices: {
                select: {
                  id: true,
                  description: true,
                  amountCents: true,
                  payments: {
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
        },
      }),
      this.db.appointment.findFirst({
        where: {
          patientId: account.patientId,
          patient: ownedPatient,
          status: 'BOOKED',
          scheduledAt: { gte: new Date() },
        },
        orderBy: { scheduledAt: 'asc' },
        select: { scheduledAt: true },
      }),
    ]);
    if (!record)
      throw new NotFoundException(
        'No patient record is linked to this account.',
      );
    await this.db.auditLog.create({
      data: {
        ...auditContext('PATIENT'),
        userId: user.sub,
        action: 'PORTAL_RECORD_VIEWED',
        entityType: 'Patient',
        entityId: account.patientId,
        patientId: account.patientId,
      },
    });
    return { ...record, nextAppointment: nextAppointment?.scheduledAt ?? null };
  }
}
