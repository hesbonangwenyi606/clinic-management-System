import { auditContext } from '../prisma/audit-event';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { createHash } from 'node:crypto';
import {
  CreatePatientDto,
  UnpaidConsultationDto,
} from './dto/create-patient.dto';
import { Prisma } from '@prisma/client';
import {
  handlePatientIdNumberConflict,
  normalizePatientIdNumber,
} from './patient-id-number';
import {
  patientIdentitySelect,
  visitSummarySelect,
} from '../visits/visit.projections';

const patientAdministrationSelect = {
  ...patientIdentitySelect,
  id: true,
  idNumber: true,
  dateOfBirth: true,
  age: true,
  gender: true,
  phone: true,
  email: true,
  address: true,
  emergencyContact: true,
  nextOfKin: true,
  patientAction: true,
  createdAt: true,
  updatedAt: true,
  archivedAt: true,
} satisfies Prisma.PatientSelect;

@Injectable()
export class PatientsService {
  constructor(private readonly prisma: PrismaService) {}

  async receptionAlerts(adminId: string, after?: string, afterId?: string) {
    if (after === undefined && afterId === undefined) {
      return { cursor: { after: new Date().toISOString() }, alerts: [] };
    }
    const since = new Date(after ?? '');
    if (!Number.isFinite(since.getTime()) || since.toISOString() !== after) {
      throw new BadRequestException('Invalid registration alert cursor.');
    }
    const events = await this.prisma.auditLog.findMany({
      where: {
        action: 'PATIENT_CREATED',
        entityType: 'Patient',
        userId: { not: adminId },
        user: {
          OR: [
            { role: 'RECEPTIONIST' },
            { additionalRoles: { has: 'RECEPTIONIST' } },
          ],
        },
        OR: [
          { createdAt: { gt: since } },
          ...(afterId ? [{ createdAt: since, id: { gt: afterId } }] : []),
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, entityId: true, createdAt: true },
      take: 25,
    });
    const last = events.at(-1);
    if (!last) return { cursor: { after, afterId }, alerts: [] };

    const patients = await this.prisma.patient.findMany({
      where: {
        id: { in: events.map((event) => event.entityId) },
        archivedAt: null,
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        patientNumber: true,
      },
    });
    const byId = new Map(patients.map((patient) => [patient.id, patient]));
    const alerts = events.flatMap((event) => {
      const patient = byId.get(event.entityId);
      return patient
        ? [
            {
              id: event.id,
              registeredAt: event.createdAt.toISOString(),
              name: `${patient.firstName} ${patient.lastName}`,
              patientNumber: patient.patientNumber,
            },
          ]
        : [];
    });
    return {
      cursor: { after: last.createdAt.toISOString(), afterId: last.id },
      alerts,
    };
  }

  async list(search?: string, pageValue?: string, pageSizeValue?: string) {
    const page = this.parsePositiveInteger(pageValue, 1, 'page');
    const pageSize = Math.min(
      this.parsePositiveInteger(pageSizeValue, 20, 'pageSize'),
      100,
    );
    const term = search?.trim();
    const where = {
      archivedAt: null,
      ...(term
        ? {
            OR: [
              {
                patientNumber: { contains: term, mode: 'insensitive' as const },
              },
              {
                legacyPatientNumber: {
                  equals: term,
                  mode: 'insensitive' as const,
                },
              },
              { firstName: { contains: term, mode: 'insensitive' as const } },
              { lastName: { contains: term, mode: 'insensitive' as const } },
              { phone: { contains: term } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.patient.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          patientNumber: true,
          firstName: true,
          lastName: true,
          dateOfBirth: true,
          age: true,
          gender: true,
          phone: true,
          createdAt: true,
        },
      }),
      this.prisma.patient.count({ where }),
    ]);

    return { items, page, pageSize, total };
  }

  async summary() {
    const groups = await this.prisma.patient.groupBy({
      by: ['patientAction'],
      where: { archivedAt: null },
      _count: { _all: true },
    });
    const actions = { EMERGENCY: 0, URGENT: 0, ROUTINE: 0 };
    let total = 0;
    for (const group of groups) {
      total += group._count._all;
      if (group.patientAction) actions[group.patientAction] = group._count._all;
    }
    return { total, actions };
  }

  async get(
    id: string,
    userId?: string,
    access = { payments: false, visitReason: false, medicalAlerts: false },
  ) {
    const patient = await this.prisma.patient.findUnique({
      where: { id },
      select: {
        ...patientAdministrationSelect,
        medicalAlerts: access.medicalAlerts,
        visits: {
          orderBy: { createdAt: 'desc' },
          select: {
            ...visitSummarySelect,
            reason: access.visitReason,
            archivedAt: true,
          },
        },
      },
    });
    if (!patient) throw new NotFoundException('Patient was not found.');
    if (userId)
      await this.prisma.auditLog.create({
        data: {
          ...auditContext('EMPLOYEE'),
          userId,
          action: 'PATIENT_VIEWED',
          entityType: 'Patient',
          entityId: id,
        },
      });
    if (!access.payments || !patient.visits.length) return patient;

    const payments = await this.prisma.payment.findMany({
      where: { reversal: null, invoice: { visit: { patientId: id } } },
      select: { amountCents: true, invoice: { select: { visitId: true } } },
    });
    const paidByVisit = new Map<string, number>();
    for (const {
      amountCents,
      invoice: { visitId },
    } of payments) {
      paidByVisit.set(visitId, (paidByVisit.get(visitId) ?? 0) + amountCents);
    }
    return {
      ...patient,
      visits: patient.visits.map((visit) => ({
        ...visit,
        amountPaidCents: paidByVisit.get(visit.id) ?? 0,
      })),
    };
  }

  create(data: CreatePatientDto, userId: string) {
    return this.prisma
      .$transaction((tx) => this.createPatient(tx, data, userId))
      .catch(handlePatientIdNumberConflict);
  }

  private async createPatient(
    transaction: Prisma.TransactionClient,
    data: CreatePatientDto,
    userId: string,
  ) {
    if (!data.firstName.trim() || !data.lastName.trim())
      throw new BadRequestException('Patient names cannot be blank.');
    if (data.dateOfBirth && new Date(data.dateOfBirth) > new Date())
      throw new BadRequestException('Date of birth cannot be in the future.');
    const patient = await transaction.patient.create({
      data: {
        ...data,
        idNumber: normalizePatientIdNumber(data.idNumber),
        firstName: data.firstName.trim(),
        lastName: data.lastName.trim(),
        email: data.email?.trim().toLowerCase(),
        dateOfBirth: data.dateOfBirth ? new Date(data.dateOfBirth) : undefined,
      },
      select: patientAdministrationSelect,
    });
    await transaction.auditLog.create({
      data: {
        ...auditContext('EMPLOYEE'),
        userId,
        action: 'PATIENT_CREATED',
        entityType: 'Patient',
        entityId: patient.id,
      },
    });
    return patient;
  }

  async unpaidConsultation(
    { operationId, ...data }: UnpaidConsultationDto,
    userId: string,
  ) {
    const hash = createHash('sha256')
      .update(
        JSON.stringify(
          Object.entries(data).sort(([a], [b]) => a.localeCompare(b)),
        ),
      )
      .digest('hex');
    const select = {
      id: true,
      visitNumber: true,
      createdById: true,
      intakeRequestHash: true,
      patient: { select: { id: true, patientNumber: true } },
    } satisfies Prisma.VisitSelect;
    const project = ({
      id,
      visitNumber,
      patient,
    }: {
      id: string;
      visitNumber: string;
      patient: { id: string; patientNumber: string };
    }) => ({ id, visitNumber, patient });
    const replay = async () => {
      const existing = await this.prisma.visit.findUnique({
        where: { id: operationId },
        select,
      });
      if (!existing) return null;
      if (
        existing.createdById !== userId ||
        existing.intakeRequestHash !== hash
      )
        throw new ConflictException(
          'This registration operation was already used.',
        );
      return project(existing);
    };
    const existing = await replay();
    if (existing) return existing;
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const patient = await this.createPatient(tx, data, userId);
          const visit = await tx.visit.create({
            data: {
              id: operationId,
              intakeRequestHash: hash,
              patientId: patient.id,
              type: 'OUTPATIENT',
              reason: 'Consultation',
              createdById: userId,
              workflowEvents: {
                create: {
                  toStatus: 'REGISTERED',
                  note: 'Consultation visit registered',
                  changedById: userId,
                },
              },
            },
            select,
          });
          await tx.auditLog.create({
            data: {
              ...auditContext('EMPLOYEE'),
              userId,
              action: 'VISIT_CREATED',
              entityType: 'Visit',
              entityId: visit.id,
            },
          });
          return project(visit);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
      ) {
        const saved = await replay();
        if (saved) return saved;
        if (error.code === 'P2034')
          throw new ConflictException(
            'Registration changed concurrently. Retry the same request.',
          );
      }
      return handlePatientIdNumberConflict(error);
    }
  }

  async update(
    id: string,
    data: Partial<CreatePatientDto> & { expectedUpdatedAt?: string },
    userId: string,
    canEditSafetyFields = false,
  ) {
    if (
      !canEditSafetyFields &&
      (data.allergies !== undefined || data.medicalAlerts !== undefined)
    ) {
      throw new ForbiddenException(
        'Clinical authorization is required to edit patient safety fields.',
      );
    }
    if (
      (data.firstName !== undefined && !data.firstName?.trim()) ||
      (data.lastName !== undefined && !data.lastName?.trim())
    )
      throw new BadRequestException('Patient names cannot be blank.');
    if (data.dateOfBirth && new Date(data.dateOfBirth) > new Date())
      throw new BadRequestException('Date of birth cannot be in the future.');
    return this.prisma
      .$transaction(
        async (tx) => {
          const existing = await tx.patient.findUnique({
            where: { id },
            select: { archivedAt: true, updatedAt: true },
          });
          if (!existing) throw new NotFoundException('Patient was not found.');
          if (existing.archivedAt)
            throw new BadRequestException(
              'Archived patient records cannot be edited.',
            );
          if (
            data.expectedUpdatedAt &&
            existing.updatedAt.getTime() !==
              new Date(data.expectedUpdatedAt).getTime()
          )
            throw new ConflictException(
              'Patient details changed. Reload the record before saving.',
            );
          const patch: Prisma.PatientUpdateInput = {};
          if (data.firstName !== undefined)
            patch.firstName = data.firstName.trim();
          if (data.lastName !== undefined)
            patch.lastName = data.lastName.trim();
          if (data.gender !== undefined) patch.gender = data.gender;
          if (data.patientAction !== undefined)
            patch.patientAction = data.patientAction;
          if (data.dateOfBirth !== undefined)
            patch.dateOfBirth = data.dateOfBirth
              ? new Date(data.dateOfBirth)
              : null;
          if (data.age !== undefined) patch.age = data.age;
          if (data.idNumber !== undefined)
            patch.idNumber = normalizePatientIdNumber(data.idNumber);
          for (const field of [
            'phone',
            'email',
            'address',
            'emergencyContact',
            'nextOfKin',
            'allergies',
            'medicalAlerts',
          ] as const) {
            if (data[field] !== undefined)
              patch[field] = data[field]?.trim() || null;
          }
          if (typeof patch.email === 'string')
            patch.email = patch.email.toLowerCase();
          const patient = await tx.patient.update({
            where: { id },
            data: patch,
            select: patientAdministrationSelect,
          });
          await tx.auditLog.create({
            data: {
              ...auditContext('EMPLOYEE'),
              userId,
              action: 'PATIENT_UPDATED',
              changedFields: Object.keys(patch),
              entityType: 'Patient',
              entityId: id,
            },
          });
          return patient;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      )
      .catch(handlePatientIdNumberConflict);
  }

  async remove(id: string, userId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const patient = await tx.patient.findUnique({
          where: { id },
          include: {
            _count: {
              select: {
                visits: true,
                appointments: true,
                privacyRequests: true,
              },
            },
            portalAccount: { select: { id: true } },
          },
        });
        if (!patient) throw new NotFoundException('Patient was not found.');
        const preserve =
          patient._count.visits > 0 ||
          patient._count.appointments > 0 ||
          patient._count.privacyRequests > 0 ||
          !!patient.portalAccount;
        if (preserve) {
          await tx.patient.update({
            where: { id },
            data: { archivedAt: new Date() },
          });
          if (patient.portalAccount)
            await tx.user.update({
              where: { id: patient.portalAccount.id },
              data: { active: false, sessionVersion: { increment: 1 } },
            });
        } else await tx.patient.delete({ where: { id } });
        await tx.auditLog.create({
          data: {
            ...auditContext('EMPLOYEE'),
            userId,
            action: preserve ? 'PATIENT_ARCHIVED' : 'PATIENT_DELETED',
            entityType: 'Patient',
            entityId: id,
          },
        });
        return {
          deleted: !preserve,
          message: preserve
            ? 'Patient archived. Existing history is preserved and portal access is disabled.'
            : 'Patient deleted.',
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  private parsePositiveInteger(
    value: string | undefined,
    defaultValue: number,
    name: string,
  ): number {
    if (value === undefined) return defaultValue;
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw new BadRequestException(`${name} must be a positive integer.`);
    }
    return parsed;
  }
}
