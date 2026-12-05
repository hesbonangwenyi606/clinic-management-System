import { Injectable, NotFoundException } from '@nestjs/common';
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
  async list(area: string, user: AuthenticatedUser, query: ListQuery = {}) {
    allowOperation(user, area);
    const input = operationListQuery(query);
    switch (area) {
      case 'care':
        return this.encounterCareService.careList(input, user);
      case 'labs':
        return this.encounterCareService.labsList(input);
      case 'stock':
        return this.medicationStockService.stockList(input);
      case 'movements':
        return this.medicationStockService.movementsList(input);
      case 'prescriptions':
        return this.medicationStockService.prescriptionsList(input);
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
          include: { user: { select: { firstName: true, lastName: true } } },
          orderBy,
          ...paged,
        });
      }
      default:
        throw new NotFoundException('Unknown module.');
    }
  }
}
