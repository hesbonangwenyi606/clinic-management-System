import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentsService } from '../appointments/appointments.service';
import { AuthenticatedUser } from '../auth/auth.types';
import { BillingOperationsService } from '../billing/billing-operations.service';
import { EncounterCareService } from '../care/encounter-care.service';
import { ListQuery } from '../common/pagination';
import { EmployeesService } from '../employees/employees.service';
import { MedicationStockService } from '../inventory/medication-stock.service';
import { PrismaService } from '../prisma/prisma.service';
import { operationListQuery } from '../common/operation-list-query';
import { allowOperation } from '../auth/operations-access';
import { AuditQuery } from './audit-query';
import { auditContext } from '../prisma/audit-event';

const auditProjection = {
  id: true,
  userId: true,
  user: { select: { firstName: true, lastName: true } },
  action: true,
  entityType: true,
  entityId: true,
  createdAt: true,
  actorType: true,
  outcome: true,
  correlationId: true,
  patientId: true,
  changedFields: true,
  previousRoles: true,
  resultingRoles: true,
} as const;

@Injectable()
export class OperationsDirectoryService {
  constructor(
    private readonly db: PrismaService,
    private readonly encounterCareService: EncounterCareService,
    private readonly medicationStockService: MedicationStockService,
    private readonly billingOperationsService: BillingOperationsService,
    private readonly appointmentsService: AppointmentsService,
    private readonly employeesService: EmployeesService,
  ) {}
  async auditEvents(user: AuthenticatedUser, query: AuditQuery) {
    allowOperation(user, 'audit');
    if (query.from && query.to && query.from > query.to)
      throw new BadRequestException('Invalid audit date range.');
    const cursor = query.cursor
      ? await this.db.auditLog.findUnique({
          where: { id: query.cursor },
          select: { id: true, createdAt: true },
        })
      : null;
    if (query.cursor && !cursor)
      throw new BadRequestException('Invalid audit page.');
    const end = query.to ? new Date(query.to) : undefined;
    if (end) end.setUTCDate(end.getUTCDate() + 1);
    const rows = await this.db.auditLog.findMany({
      where: {
        userId: query.actorId,
        action: query.action,
        entityType: query.entityType,
        entityId: query.resourceId,
        outcome: query.outcome,
        createdAt: {
          gte: query.from ? new Date(query.from) : undefined,
          lt: end,
        },
        OR: cursor
          ? [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ]
          : undefined,
      },
      select: auditProjection,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 51,
    });
    const items = rows.slice(0, 50);
    return { items, nextCursor: rows.length > 50 ? items.at(-1)?.id : null };
  }

  async auditEvent(user: AuthenticatedUser, id: string) {
    allowOperation(user, 'audit');
    const event = await this.db.auditLog.findUnique({
      where: { id },
      select: auditProjection,
    });
    if (!event) throw new NotFoundException('Audit event was not found.');
    return event;
  }

  async list(area: string, user: AuthenticatedUser, query: ListQuery = {}) {
    allowOperation(user, area);
    const input = operationListQuery(query);
    switch (area) {
      case 'care': {
        const rows = await this.encounterCareService.careList(input, user);
        await this.auditClinicalList(user, 'CARE_VIEWED', rows);
        return rows;
      }
      case 'labs': {
        const rows = await this.encounterCareService.labsList(input);
        await this.auditClinicalList(user, 'LABS_VIEWED', rows);
        return rows;
      }
      case 'stock':
        return this.medicationStockService.stockList(input);
      case 'movements':
        return this.medicationStockService.movementsList(input);
      case 'prescriptions': {
        const rows = await this.medicationStockService.prescriptionsList(input);
        await this.auditClinicalList(user, 'PRESCRIPTIONS_VIEWED', rows);
        return rows;
      }
      case 'invoices':
        return this.billingOperationsService.invoicesList(input);
      case 'appointments':
        return this.appointmentsService.appointmentsList(input);
      case 'expenses':
        return this.billingOperationsService.expensesList(input);
      case 'staff':
        return this.employeesService.staffList();
      case 'audit': {
        const { text, orderBy, paged } = input;
        return this.db.auditLog.findMany({
          where: text
            ? { OR: [{ action: text }, { entityId: text }] }
            : undefined,
          select: auditProjection,
          orderBy,
          ...paged,
        });
      }
      default:
        throw new NotFoundException('Unknown module.');
    }
  }
  private async auditClinicalList(
    user: AuthenticatedUser,
    action: string,
    rows: { visit: { id: string } }[],
  ) {
    const visits = [...new Set(rows.map(({ visit }) => visit.id))];
    if (!visits.length) return;
    await this.db.auditLog.createMany({
      data: visits.map((id) => ({
        ...auditContext('EMPLOYEE'),
        userId: user.sub,
        action,
        entityType: 'Visit',
        entityId: id,
      })),
    });
  }
}
