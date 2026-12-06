import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import {
  ADMIN_ROLES,
  CLINICIAN_ROLES,
  canPerform,
  careDepartmentsFor,
  hasAnyRole,
  visitTransitionsFor,
} from '@cms/access';
import { PrismaService } from '../prisma/prisma.service';
import { AuditedTransaction } from '../prisma/audited-transaction.service';
import { auditContext } from '../prisma/audit-event';
import { openVisit } from '../visits/open-visit';
import { assignedRoles, AuthenticatedUser } from '../auth/auth.types';
import { ListQuery, pagination } from '../common/pagination';
import {
  AdmitDto,
  AmendmentDto,
  BedDto,
  DischargeDto,
  TransferDto,
} from './workflows.dto';
import {
  amendmentSelect,
  careEntrySelect,
  labOrderSelect,
} from '../care/encounter-care.projections';
import { paymentReversalSelect } from '../billing/billing-operations.projections';
import { prescriptionSelect } from '../inventory/medication-stock.projections';
import {
  patientIdentitySelect,
  visitSummarySelect,
} from '../visits/visit.projections';

const clinicalRoles = [...ADMIN_ROLES, ...CLINICIAN_ROLES] as UserRole[];
const bedSelect = {
  id: true,
  ward: true,
  name: true,
  active: true,
} satisfies Prisma.BedSelect;
const admissionSelect = {
  id: true,
  visitId: true,
  bedId: true,
  clinicianId: true,
  admittedAt: true,
  dischargedAt: true,
} satisfies Prisma.AdmissionSelect;
const admissionEventSelect = {
  id: true,
  action: true,
  createdAt: true,
} satisfies Prisma.AdmissionEventSelect;
const amendments = {
  orderBy: { createdAt: 'asc' as const },
  select: amendmentSelect,
};

@Injectable()
export class WorkflowsService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditedTransaction,
  ) {}
  private clinical(user: AuthenticatedUser) {
    if (!hasAnyRole(assignedRoles(user), clinicalRoles))
      throw new ForbiddenException('Clinical authorization is required.');
  }
  beds() {
    return this.db.bed.findMany({
      where: { active: true },
      orderBy: [{ ward: 'asc' }, { name: 'asc' }],
      select: {
        ...bedSelect,
        admissions: { where: { dischargedAt: null }, select: { id: true } },
      },
    });
  }
  clinicians() {
    return this.db.user.findMany({
      where: {
        active: true,
        OR: [
          { role: { in: clinicalRoles } },
          { additionalRoles: { hasSome: clinicalRoles } },
        ],
      },
      select: { id: true, firstName: true, lastName: true },
      orderBy: { firstName: 'asc' },
    });
  }
  bed(data: BedDto, user: AuthenticatedUser) {
    if (!hasAnyRole(assignedRoles(user), ADMIN_ROLES))
      throw new ForbiddenException('Administrator access is required.');
    return this.audit.run(user, 'BED_CREATED', (tx) =>
      tx.bed.create({ data, select: bedSelect }),
    );
  }
  async admissions(query: ListQuery, user: AuthenticatedUser) {
    const { skip, take, search } = pagination(query);
    if (query.status && !['ACTIVE', 'DISCHARGED'].includes(query.status))
      throw new BadRequestException('Invalid admission status.');
    const clinical = canPerform(assignedRoles(user), 'visits.chart');
    const admissions = await this.db.admission.findMany({
      where: {
        dischargedAt: query.status === 'DISCHARGED' ? { not: null } : null,
        ...(search
          ? {
              visit: {
                patient: {
                  OR: [
                    { firstName: { contains: search, mode: 'insensitive' } },
                    { lastName: { contains: search, mode: 'insensitive' } },
                    {
                      patientNumber: { contains: search, mode: 'insensitive' },
                    },
                  ],
                },
              },
            }
          : {}),
      },
      select: {
        ...admissionSelect,
        dischargeSummary: clinical,
        bed: { select: bedSelect },
        clinician: { select: { firstName: true, lastName: true } },
        visit: {
          select: {
            id: true,
            visitNumber: true,
            patientId: true,
            status: true,
            patient: { select: patientIdentitySelect },
          },
        },
        events: {
          orderBy: { createdAt: 'asc' },
          select: { ...admissionEventSelect, details: clinical },
        },
      },
      orderBy: [{ admittedAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
    if (clinical && admissions.length) {
      await this.db.auditLog.createMany({
        data: admissions.map((admission) => ({
          ...auditContext('EMPLOYEE'),
          userId: user.sub,
          action: 'ADMISSION_VIEWED',
          entityType: 'Admission',
          entityId: admission.id,
          patientId: admission.visit.patientId,
        })),
      });
    }
    return admissions.map(
      ({ visit: { patientId: _patientId, ...visit }, ...admission }) => ({
        ...admission,
        visit,
      }),
    );
  }
  private async availableBed(tx: Prisma.TransactionClient, id: string) {
    const bed = await tx.bed.findUnique({
      where: { id },
      include: {
        admissions: { where: { dischargedAt: null }, select: { id: true } },
      },
    });
    if (!bed?.active) throw new NotFoundException('Bed is unavailable.');
    if (bed.admissions.length)
      throw new ConflictException('Bed is already occupied.');
    return bed;
  }
  admit(data: AdmitDto, user: AuthenticatedUser) {
    this.clinical(user);
    return this.audit.run(user, 'ADMISSION_CREATED', async (tx) => {
      const visit = await openVisit(tx, data.visitId);
      if (
        !visitTransitionsFor(assignedRoles(user), visit.status).includes(
          'ADMITTED',
        ) &&
        visit.status !== 'ADMITTED'
      )
        throw new BadRequestException(
          'Visit cannot be admitted in its current state.',
        );
      const patient = await tx.patient.findUnique({
        where: { id: visit.patientId },
        select: { archivedAt: true },
      });
      if (!patient || patient.archivedAt)
        throw new BadRequestException('Patient is archived.');
      if (
        await tx.admission.findFirst({
          where: {
            dischargedAt: null,
            visit: { patientId: visit.patientId },
          },
        })
      )
        throw new ConflictException('Patient already has an active admission.');
      await this.availableBed(tx, data.bedId);
      const clinician = await tx.user.findUnique({
        where: { id: data.clinicianId },
      });
      if (
        !clinician?.active ||
        !hasAnyRole(assignedRoles(clinician), clinicalRoles)
      )
        throw new BadRequestException('Select an active clinician.');
      const record = await tx.admission.create({
        data: {
          visitId: data.visitId,
          bedId: data.bedId,
          clinicianId: data.clinicianId,
          events: {
            create: {
              action: 'ADMITTED',
              details: data.reason,
              recordedBy: user.sub,
            },
          },
        },
        select: admissionSelect,
      });
      await tx.visit.update({
        where: { id: visit.id },
        data: {
          type: 'INPATIENT',
          status: 'ADMITTED',
          currentDepartment: 'RECOVERY',
        },
      });
      await tx.workflowEvent.create({
        data: {
          visitId: visit.id,
          fromStatus: visit.status,
          toStatus: 'ADMITTED',
          note: data.reason,
          changedById: user.sub,
        },
      });
      return record;
    });
  }
  transfer(id: string, data: TransferDto, user: AuthenticatedUser) {
    if (!hasAnyRole(assignedRoles(user), [...clinicalRoles, 'RECOVERY_NURSE']))
      throw new ForbiddenException();
    return this.audit.run(user, 'ADMISSION_TRANSFERRED', async (tx) => {
      const admission = await tx.admission.findUnique({
        where: { id },
        include: { bed: true },
      });
      if (!admission) throw new NotFoundException('Admission was not found.');
      if (admission.dischargedAt)
        throw new ConflictException('Admission is closed.');
      await openVisit(tx, admission.visitId);
      const bed = await this.availableBed(tx, data.bedId);
      await tx.admissionEvent.create({
        data: {
          admissionId: id,
          action: 'TRANSFERRED',
          details: `${admission.bed.ward}/${admission.bed.name} to ${bed.ward}/${bed.name}: ${data.reason}`,
          recordedBy: user.sub,
        },
      });
      return tx.admission.update({
        where: { id },
        data: { bedId: bed.id },
        select: admissionSelect,
      });
    });
  }
  discharge(id: string, data: DischargeDto, user: AuthenticatedUser) {
    this.clinical(user);
    return this.audit.run(user, 'ADMISSION_DISCHARGED', async (tx) => {
      const admission = await tx.admission.findUnique({
        where: { id },
        include: { visit: true },
      });
      if (!admission) throw new NotFoundException('Admission was not found.');
      if (admission.visit.archivedAt)
        throw new ConflictException(
          'Resolve the archived visit before discharging this admission.',
        );
      if (admission.dischargedAt)
        throw new ConflictException('Admission is closed.');
      if (
        !visitTransitionsFor(
          assignedRoles(user),
          admission.visit.status,
        ).includes('DISCHARGED')
      )
        throw new BadRequestException('Visit cannot be discharged.');
      await tx.visit.update({
        where: { id: admission.visitId },
        data: { status: 'DISCHARGED', currentDepartment: null },
      });
      await tx.workflowEvent.create({
        data: {
          visitId: admission.visitId,
          fromStatus: admission.visit.status,
          toStatus: 'DISCHARGED',
          note: data.summary,
          changedById: user.sub,
        },
      });
      await tx.admissionEvent.create({
        data: {
          admissionId: id,
          action: 'DISCHARGED',
          details: data.summary,
          recordedBy: user.sub,
        },
      });
      return tx.admission.update({
        where: { id },
        data: { dischargedAt: new Date(), dischargeSummary: data.summary },
        select: admissionSelect,
      });
    });
  }
  amend(
    kind: 'care' | 'labs',
    id: string,
    data: AmendmentDto,
    user: AuthenticatedUser,
  ) {
    return this.audit.run(
      user,
      kind === 'care' ? 'CARE_AMENDED' : 'LAB_AMENDED',
      async (tx) => {
        if (kind === 'care') {
          const record = await tx.careEntry.findUnique({ where: { id } });
          if (!record) throw new NotFoundException('Care entry was not found.');
          if (
            !canPerform(
              assignedRoles(user),
              'care.' + record.department.toLowerCase(),
            ) ||
            (!hasAnyRole(assignedRoles(user), ADMIN_ROLES) &&
              record.recordedBy !== user.sub)
          )
            throw new ForbiddenException(
              'Only the original author or an administrator may amend this note.',
            );
        } else {
          if (!canPerform(assignedRoles(user), 'labs.result'))
            throw new ForbiddenException();
          const record = await tx.labOrder.findUnique({ where: { id } });
          if (!record) throw new NotFoundException('Lab order was not found.');
          if (record.status !== 'RESULTED')
            throw new BadRequestException('Only final results may be amended.');
        }
        return tx.recordAmendment.create({
          data: {
            ...data,
            ...(kind === 'care' ? { careEntryId: id } : { labOrderId: id }),
            recordedBy: user.sub,
          },
          select: amendmentSelect,
        });
      },
    );
  }
  reverse(id: string, reason: string, user: AuthenticatedUser) {
    if (!hasAnyRole(assignedRoles(user), [...ADMIN_ROLES, 'ACCOUNTANT']))
      throw new ForbiddenException('Accounting approval is required.');
    return this.audit.run(user, 'PAYMENT_REVERSED', async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { id },
        include: { reversal: true },
      });
      if (!payment) throw new NotFoundException('Payment was not found.');
      if (payment.reversal)
        throw new ConflictException('Payment is already reversed.');
      return tx.paymentReversal.create({
        data: { paymentId: id, reason, recordedBy: user.sub },
        select: paymentReversalSelect,
      });
    });
  }
  async chart(id: string, user: AuthenticatedUser) {
    const roles = assignedRoles(user);
    if (!canPerform(roles, 'visits.chart')) throw new ForbiddenException();
    const { patientId, ...chart } = await this.audit.run(
      user,
      'CHART_VIEWED',
      async (tx) => {
        const record = await tx.visit.findUnique({
          where: { id },
          select: {
            ...visitSummarySelect,
            patientId: true,
            reason: true,
            patient: {
              select: {
                ...patientIdentitySelect,
                dateOfBirth: true,
                allergies: true,
                medicalAlerts: true,
              },
            },
            careEntries: {
              where: { department: { in: careDepartmentsFor(roles) } },
              select: { ...careEntrySelect, amendments },
              orderBy: { createdAt: 'asc' },
            },
            labOrders: canPerform(roles, 'labs.read')
              ? {
                  select: { ...labOrderSelect, amendments },
                  orderBy: { createdAt: 'asc' },
                }
              : false,
            prescriptions: canPerform(roles, 'prescriptions.read')
              ? {
                  select: {
                    ...prescriptionSelect,
                    stockItem: { select: { name: true } },
                  },
                  orderBy: { createdAt: 'asc' },
                }
              : false,
            admission: {
              select: {
                ...admissionSelect,
                dischargeSummary: true,
                bed: { select: { ward: true, name: true } },
                events: {
                  orderBy: { createdAt: 'asc' },
                  select: { ...admissionEventSelect, details: true },
                },
              },
            },
          },
        });
        if (!record) throw new NotFoundException('Visit was not found.');
        return record;
      },
      (record) => ({ entityType: 'Visit', patientId: record.patientId }),
    );
    void patientId;
    return chart;
  }
}
