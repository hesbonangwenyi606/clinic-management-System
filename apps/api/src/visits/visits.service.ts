import { auditContext } from '../prisma/audit-event';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, VisitStatus } from '@prisma/client';
import { visitTransitionsFor, canPerform, type RoleSet } from '@cms/access';
import { ListQuery, pagination } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { CreateVisitDto } from './dto/create-visit.dto';
import { UpdateVisitStatusDto } from './dto/update-visit-status.dto';
import { UpdateVisitDto } from './dto/update-visit.dto';
import { patientIdentitySelect, visitSummarySelect } from './visit.projections';

const ALLOWED_TRANSITIONS: Record<VisitStatus, VisitStatus[]> = {
  REGISTERED: ['WAITING', 'IN_PROGRESS', 'ADMITTED', 'CANCELLED'],
  WAITING: ['IN_PROGRESS', 'REFERRED', 'ADMITTED', 'CANCELLED'],
  IN_PROGRESS: [
    'WAITING',
    'REFERRED',
    'ADMITTED',
    'UNDER_OBSERVATION',
    'COMPLETED',
    'DISCHARGED',
  ],
  REFERRED: ['WAITING', 'IN_PROGRESS', 'ADMITTED', 'CANCELLED'],
  ADMITTED: ['IN_PROGRESS', 'UNDER_OBSERVATION', 'COMPLETED', 'DISCHARGED'],
  UNDER_OBSERVATION: ['IN_PROGRESS', 'COMPLETED', 'DISCHARGED'],
  COMPLETED: ['DISCHARGED'],
  DISCHARGED: [],
  CANCELLED: [],
};

@Injectable()
export class VisitsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    statusValue?: string,
    roles?: RoleSet,
    query: ListQuery = {},
    actorId?: string,
  ) {
    const { skip, take, search } = pagination(query);
    let status: VisitStatus | undefined;
    if (statusValue) {
      if (
        statusValue !== 'OPEN' &&
        !Object.values(VisitStatus).includes(statusValue as VisitStatus)
      ) {
        throw new BadRequestException('Unknown visit status.');
      }
      if (statusValue !== 'OPEN') status = statusValue as VisitStatus;
    }
    const clinical = !!roles && canPerform(roles, 'visits.chart');
    const visits = await this.prisma.visit.findMany({
      where: {
        archivedAt: null,
        status:
          statusValue === 'OPEN'
            ? { notIn: ['COMPLETED', 'DISCHARGED', 'CANCELLED'] }
            : status,
        ...(search && {
          OR: [
            { visitNumber: { contains: search, mode: 'insensitive' } },
            { legacyVisitNumber: { equals: search, mode: 'insensitive' } },
            {
              patient: {
                OR: [
                  { firstName: { contains: search, mode: 'insensitive' } },
                  { lastName: { contains: search, mode: 'insensitive' } },
                  { patientNumber: { contains: search, mode: 'insensitive' } },
                ],
              },
            },
          ],
        }),
      },
      orderBy: [{ arrivedAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
      select: {
        ...visitSummarySelect,
        reason: clinical,
        patient: {
          select: {
            ...patientIdentitySelect,
            id: true,
            phone: !!roles && canPerform(roles, 'patients.read'),
          },
        },
      },
    });
    if (actorId && clinical && visits.length) {
      await this.prisma.auditLog.createMany({
        data: visits.map((visit) => ({
          ...auditContext('EMPLOYEE'),
          userId: actorId,
          action: 'VISIT_SUMMARY_VIEWED',
          entityType: 'Visit',
          entityId: visit.id,
          patientId: visit.patient.id,
        })),
      });
    }
    return visits;
  }
  async summary() {
    const [active, waiting] = await this.prisma.$transaction(
      [
        this.prisma.visit.count({
          where: {
            archivedAt: null,
            status: { notIn: ['COMPLETED', 'DISCHARGED', 'CANCELLED'] },
          },
        }),
        this.prisma.visit.count({
          where: {
            archivedAt: null,
            status: { in: ['REGISTERED', 'WAITING'] },
          },
        }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return { active, waiting };
  }

  async history(id: string, roles: RoleSet = [], actorId?: string) {
    const visit = await this.prisma.visit.findUnique({
      where: { id },
      select: { id: true, patientId: true },
    });
    if (!visit) throw new NotFoundException('Visit was not found.');
    const clinical = canPerform(roles, 'visits.chart');
    const events = await this.prisma.workflowEvent.findMany({
      where: { visitId: id },
      orderBy: { changedAt: 'asc' },
      select: {
        id: true,
        fromStatus: true,
        toStatus: true,
        changedAt: true,
        note: clinical,
        changedBy: { select: { firstName: true, lastName: true } },
      },
    });
    if (actorId && clinical && events.some((event) => event.note)) {
      await this.prisma.auditLog.create({
        data: {
          ...auditContext('EMPLOYEE'),
          userId: actorId,
          action: 'VISIT_HISTORY_VIEWED',
          entityType: 'Visit',
          entityId: id,
          patientId: visit.patientId,
        },
      });
    }
    return events;
  }

  private mutate<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma
      .$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      })
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2034'
        )
          throw new ConflictException(
            'Visit or related records changed. Refresh and try again.',
          );
        throw error;
      });
  }

  async update(id: string, data: UpdateVisitDto, userId: string) {
    if (data.reason.trim().length < 2)
      throw new BadRequestException(
        'Visit reason must contain at least two characters.',
      );
    return this.mutate(async (tx) => {
      const existing = await tx.visit.findUnique({
        where: { id },
        select: {
          status: true,
          archivedAt: true,
          admission: { select: { dischargedAt: true } },
        },
      });
      if (!existing) throw new NotFoundException('Visit was not found.');
      if (
        existing.archivedAt ||
        ['COMPLETED', 'DISCHARGED', 'CANCELLED'].includes(existing.status)
      )
        throw new ConflictException(
          'Closed or archived visit details cannot be edited.',
        );
      if (existing.admission && data.type !== 'INPATIENT')
        throw new ConflictException(
          'A visit with admission history must remain inpatient.',
        );
      const visit = await tx.visit.update({
        where: { id },
        data: { type: data.type, reason: data.reason.trim() },
        select: visitSummarySelect,
      });
      await tx.auditLog.create({
        data: {
          ...auditContext('EMPLOYEE'),
          userId,
          action: 'VISIT_UPDATED',
          entityType: 'Visit',
          entityId: id,
        },
      });
      return visit;
    });
  }

  async remove(id: string, userId: string) {
    return this.mutate(async (tx) => {
      const visit = await tx.visit.findUnique({
        where: { id },
        select: {
          archivedAt: true,
          admission: { select: { dischargedAt: true } },
          _count: {
            select: {
              workflowEvents: true,
              careEntries: true,
              labOrders: true,
              invoices: true,
              prescriptions: true,
            },
          },
        },
      });
      if (!visit) throw new NotFoundException('Visit was not found.');
      if (visit.archivedAt) return { deleted: false, archived: true };
      if (visit.admission && !visit.admission.dischargedAt)
        throw new ConflictException(
          'Close the active admission before archiving this visit.',
        );
      const counts = visit._count;
      if (
        visit.admission ||
        counts.workflowEvents ||
        counts.careEntries ||
        counts.labOrders ||
        counts.invoices ||
        counts.prescriptions
      ) {
        await tx.visit.update({
          where: { id },
          data: { archivedAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            ...auditContext('EMPLOYEE'),
            userId,
            action: 'VISIT_ARCHIVED',
            entityType: 'Visit',
            entityId: id,
          },
        });
        return { deleted: false, archived: true };
      }
      await tx.visit.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          ...auditContext('EMPLOYEE'),
          userId,
          action: 'VISIT_DELETED',
          entityType: 'Visit',
          entityId: id,
        },
      });
      return { deleted: true };
    });
  }

  async create(data: CreateVisitDto, userId: string) {
    if (!data.reason.trim())
      throw new BadRequestException('Visit reason cannot be blank.');
    return this.prisma.$transaction(
      async (transaction) => {
        const patient = await transaction.patient.findUnique({
          where: { id: data.patientId },
          select: { id: true, archivedAt: true },
        });
        if (!patient) throw new NotFoundException('Patient was not found.');
        if (patient.archivedAt)
          throw new BadRequestException(
            'Archived patients cannot open new visits.',
          );
        const visit = await transaction.visit.create({
          data: {
            patientId: data.patientId,
            type: data.type,
            reason: data.reason.trim(),
            createdById: userId,
            workflowEvents: {
              create: {
                fromStatus: null,
                toStatus: VisitStatus.REGISTERED,
                note: 'Visit registered',
                changedById: userId,
              },
            },
          },
          select: {
            ...visitSummarySelect,
            patient: { select: patientIdentitySelect },
          },
        });
        await transaction.auditLog.create({
          data: {
            ...auditContext('EMPLOYEE'),
            userId,
            action: 'VISIT_CREATED',
            entityType: 'Visit',
            entityId: visit.id,
          },
        });
        return visit;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async updateStatus(
    id: string,
    data: UpdateVisitStatusDto,
    userId: string,
    role: RoleSet,
  ) {
    return this.mutate(async (transaction) => {
      const visit = await transaction.visit.findUnique({
        where: { id },
        select: { status: true, archivedAt: true },
      });
      if (!visit) throw new NotFoundException('Visit was not found.');
      if (visit.archivedAt)
        throw new ConflictException('Archived visits cannot change status.');
      if (!ALLOWED_TRANSITIONS[visit.status].includes(data.status)) {
        throw new BadRequestException(
          `Visit cannot move from ${visit.status} to ${data.status}.`,
        );
      }
      if (!visitTransitionsFor(role, visit.status).includes(data.status))
        throw new ForbiddenException('Your role cannot make this transition.');
      if (data.status === 'ADMITTED')
        throw new BadRequestException(
          'Use the admission form to assign a bed and clinician.',
        );
      if (['COMPLETED', 'DISCHARGED', 'CANCELLED'].includes(data.status)) {
        const admission = await transaction.admission.findUnique({
          where: { visitId: id },
          select: { dischargedAt: true },
        });
        if (admission && !admission.dischargedAt)
          throw new BadRequestException(
            'Use the inpatient discharge form to release the bed and record a summary.',
          );
      }

      const changed = await transaction.visit.updateMany({
        where: { id, status: visit.status },
        data: { status: data.status },
      });
      if (changed.count !== 1)
        throw new ConflictException('Visit changed. Refresh and try again.');
      const updated = await transaction.visit.findUniqueOrThrow({
        where: { id },
        select: visitSummarySelect,
      });
      await transaction.workflowEvent.create({
        data: {
          visitId: id,
          fromStatus: visit.status,
          toStatus: data.status,
          note: data.note?.trim(),
          changedById: userId,
        },
      });
      await transaction.auditLog.create({
        data: {
          ...auditContext('EMPLOYEE'),
          userId,
          action: 'VISIT_STATUS_CHANGED',
          entityType: 'Visit',
          entityId: id,
        },
      });
      return updated;
    });
  }
}
