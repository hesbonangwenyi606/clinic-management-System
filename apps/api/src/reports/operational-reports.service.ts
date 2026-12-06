import { auditContext } from '../prisma/audit-event';
import {
  ADMIN_ROLES,
  canPerform,
  careDepartmentsFor,
  hasAnyRole,
  modulesFor,
  STAFF_ROLES,
} from '@cms/access';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { assignedRoles, AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { parseReportFilters, ReportFilters } from '../reports/report-filters';

import { allowOperation } from '../auth/operations-access';

@Injectable()
export class OperationalReportsService {
  constructor(private readonly db: PrismaService) {}
  async recordExportRetrieval(user: AuthenticatedUser, resource: string) {
    await this.db.auditLog.create({
      data: {
        ...auditContext('EMPLOYEE'),
        userId: user.sub,
        action: 'REPORT_EXPORT_DATA_RETRIEVED',
        entityType: 'Report',
        entityId: resource,
      },
    });
  }
  async patientFlow(user: AuthenticatedUser, input: ReportFilters) {
    allowOperation(user, 'reports');
    if (!input.from || !input.to)
      throw new BadRequestException('Choose a start and end date.');
    const { dateRange, status, filters } = parseReportFilters(input);
    if (
      !dateRange?.gte ||
      !dateRange.lt ||
      dateRange.lt.getTime() - dateRange.gte.getTime() > 366 * 86400000
    )
      throw new BadRequestException('Choose a period of at most 366 days.');
    const visits = await this.db.visit.findMany({
      where: { arrivedAt: dateRange, status },
      orderBy: [{ arrivedAt: 'asc' }, { id: 'asc' }],
      take: 5001,
      select: {
        id: true,
        visitNumber: true,
        arrivedAt: true,
        status: true,
        patient: {
          select: {
            id: true,
            patientNumber: true,
            firstName: true,
            lastName: true,
          },
        },
        createdBy: { select: { firstName: true, lastName: true } },
        workflowEvents: {
          orderBy: { changedAt: 'asc' },
          select: {
            toStatus: true,
            changedAt: true,
            changedBy: { select: { firstName: true, lastName: true } },
          },
        },
        careEntries: {
          orderBy: { createdAt: 'asc' },
          select: {
            department: true,
            createdAt: true,
            author: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });
    if (visits.length > 5000)
      throw new BadRequestException(
        'More than 5,000 visits match. Choose a shorter period.',
      );
    return { filters, visits };
  }
  async dashboard(user: AuthenticatedUser) {
    const roles = assignedRoles(user);
    if (!hasAnyRole(roles, [...ADMIN_ROLES, ...STAFF_ROLES]))
      throw new ForbiddenException('This dashboard is for clinic staff.');
    const now = new Date();
    const date = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Africa/Nairobi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const today = parseReportFilters({ from: date, to: date }).dateRange;
    const modules = modulesFor(roles);
    const metrics: {
      key: string;
      menu: string;
      read: () => Promise<number>;
    }[] = [];
    const add = (key: string, menu: string, read: () => Promise<number>) =>
      metrics.push({ key, menu, read });

    if (canPerform(roles, 'visits.read'))
      add('visitsToday', 'desk', () =>
        this.db.visit.count({ where: { arrivedAt: today } }),
      );
    if (canPerform(roles, 'care.read')) {
      for (const department of careDepartmentsFor(roles)) {
        add(department, department.toLowerCase(), () =>
          this.db.careEntry.count({ where: { department, createdAt: today } }),
        );
      }
    }
    if (canPerform(roles, 'labs.read'))
      add('pendingLabs', 'labs', () =>
        this.db.labOrder.count({ where: { status: 'REQUESTED' } }),
      );
    if (
      modules.includes('prescriptions') &&
      canPerform(roles, 'prescriptions.read')
    ) {
      add('pendingPrescriptions', 'prescriptions', () =>
        this.db.prescription.count({
          where: {
            dispensedAt: null,
            visit: {
              status: { notIn: ['COMPLETED', 'DISCHARGED', 'CANCELLED'] },
            },
          },
        }),
      );
    }
    if (canPerform(roles, 'stock.read'))
      add('stockAlerts', 'stock', () =>
        this.db.stockItem.count({
          where: {
            OR: [
              { quantity: { lte: this.db.stockItem.fields.reorderLevel } },
              { expiresAt: { lte: new Date(now.getTime() + 30 * 86_400_000) } },
            ],
          },
        }),
      );
    if (canPerform(roles, 'movements.read'))
      add('stockMovements', 'movements', () =>
        this.db.stockMovement.count({ where: { createdAt: today } }),
      );
    if (modules.includes('inpatient'))
      add('currentAdmissions', 'inpatient', () =>
        this.db.admission.count({ where: { dischargedAt: null } }),
      );
    const appointmentMenu = canPerform(roles, 'appointments.read')
      ? 'appointments'
      : 'reports';
    if (
      canPerform(roles, 'appointments.read') ||
      canPerform(roles, 'reports.read')
    ) {
      add('appointmentsToday', appointmentMenu, () =>
        this.db.appointment.count({
          where: { status: 'BOOKED', scheduledAt: today },
        }),
      );
    }
    if (canPerform(roles, 'invoices.read'))
      add(
        'collectionsToday',
        'invoices',
        async () =>
          (
            await this.db.payment.aggregate({
              where: { createdAt: today },
              _sum: { amountCents: true },
            })
          )._sum.amountCents ?? 0,
      );
    if (canPerform(roles, 'expenses.read'))
      add(
        'expensesToday',
        'expenses',
        async () =>
          (
            await this.db.expense.aggregate({
              where: { incurredAt: today },
              _sum: { amountCents: true },
            })
          )._sum.amountCents ?? 0,
      );
    if (canPerform(roles, 'staff.read'))
      add('activeStaff', 'staff', () =>
        this.db.user.count({
          where: { active: true, role: { not: 'PATIENT' } },
        }),
      );

    return {
      generatedAt: now.toISOString(),
      metrics: await Promise.all(
        metrics.map(async ({ key, menu, read }) => ({
          key,
          menu,
          value: await read(),
        })),
      ),
    };
  }
  async reports(user: AuthenticatedUser, input: ReportFilters = {}) {
    allowOperation(user, 'reports');
    const { dateRange, status, department, method, filters } =
      parseReportFilters(input);
    const visitWhere = { arrivedAt: dateRange, status };
    const [
      patients,
      visits,
      invoices,
      payments,
      reversals,
      stock,
      labPending,
      appointments,
      departments,
      drugUsage,
      expenses,
      allInvoices,
      allPayments,
      served,
    ] = await this.db.$transaction(
      [
        this.db.patient.count({ where: { createdAt: dateRange } }),
        this.db.visit.groupBy({
          by: ['status'],
          orderBy: { status: 'asc' },
          where: visitWhere,
          _count: true,
        }),
        this.db.invoice.aggregate({
          where: { createdAt: dateRange },
          _sum: { amountCents: true },
        }),
        this.db.payment.groupBy({
          by: ['method'],
          orderBy: { method: 'asc' },
          where: { createdAt: dateRange, method },
          _sum: { amountCents: true },
        }),
        this.db.payment.aggregate({
          where: { method, reversal: { is: { createdAt: dateRange } } },
          _sum: { amountCents: true },
        }),
        this.db.stockItem.findMany({
          select: {
            id: true,
            name: true,
            batch: true,
            quantity: true,
            reorderLevel: true,
            expiresAt: true,
          },
        }),
        this.db.labOrder.count({
          where: { status: 'REQUESTED', createdAt: dateRange },
        }),
        this.db.appointment.count({
          where: { status: 'BOOKED', scheduledAt: dateRange },
        }),
        this.db.careEntry.groupBy({
          by: ['department'],
          orderBy: { department: 'asc' },
          where: { createdAt: dateRange, department },
          _count: true,
        }),
        this.db.prescription.groupBy({
          by: ['stockItemId'],
          orderBy: { stockItemId: 'asc' },
          where: { dispensedAt: dateRange ?? { not: null } },
          _sum: { quantity: true },
        }),
        this.db.expense.aggregate({
          where: { incurredAt: dateRange },
          _sum: { amountCents: true },
        }),
        this.db.invoice.aggregate({ _sum: { amountCents: true } }),
        this.db.payment.aggregate({
          where: { reversal: null },
          _sum: { amountCents: true },
        }),
        this.db.$queryRaw<
          { count: bigint }[]
        >(Prisma.sql`SELECT COUNT(DISTINCT "patientId") AS count FROM "Visit" WHERE TRUE
        ${dateRange?.gte ? Prisma.sql`AND "arrivedAt" >= ${dateRange.gte}` : Prisma.empty}
        ${dateRange?.lt ? Prisma.sql`AND "arrivedAt" < ${dateRange.lt}` : Prisma.empty}
        ${status ? Prisma.sql`AND "status" = ${status}::"VisitStatus"` : Prisma.empty}`),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const billedCents = invoices._sum.amountCents ?? 0;
    const collectedCents = payments.reduce(
      (sum, p) => sum + (p._sum?.amountCents ?? 0),
      0,
    );
    const reversalCents = reversals._sum.amountCents ?? 0;
    const expensesCents = expenses._sum.amountCents ?? 0;
    return {
      filters,
      generatedAt: new Date().toISOString(),
      patients,
      patientsServed: Number(served[0]?.count ?? 0),
      visits,
      billedCents,
      collectedCents,
      reversalCents,
      netRecordedCents: collectedCents - reversalCents,
      recordedNetLessExpensesCents:
        collectedCents - reversalCents - expensesCents,
      expensesCents,
      outstandingCents:
        (allInvoices._sum.amountCents ?? 0) -
        (allPayments._sum.amountCents ?? 0),
      departments,
      payments,
      labPending,
      appointments,
      drugUsage: drugUsage.map((d) => ({
        ...d,
        name: stock.find((s) => s.id === d.stockItemId)?.name ?? d.stockItemId,
      })),
      stockAlerts: stock.filter(
        (s) =>
          s.quantity <= s.reorderLevel ||
          s.expiresAt <= new Date(Date.now() + 30 * 86400000),
      ),
    };
  }
}
