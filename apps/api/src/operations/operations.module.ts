import { Module } from '@nestjs/common';
import { AppointmentsService } from '../appointments/appointments.service';
import { EmployeesModule } from '../employees/employees.module';
import { BillingOperationsService } from '../billing/billing-operations.service';
import { EncounterCareService } from '../care/encounter-care.service';
import { MedicationStockService } from '../inventory/medication-stock.service';
import { PatientPortalService } from '../portal/patient-portal.service';
import { AuditedTransactionModule } from '../prisma/audited-transaction.service';
import { OperationalReportsService } from '../reports/operational-reports.service';
import { OperationsDirectoryService } from './operations-directory.service';
import { OperationsController } from './operations.controller';

@Module({
  imports: [EmployeesModule, AuditedTransactionModule],
  controllers: [OperationsController],
  providers: [
    OperationsDirectoryService,
    EncounterCareService,
    MedicationStockService,
    BillingOperationsService,
    AppointmentsService,
    PatientPortalService,
    OperationalReportsService,
  ],
})
export class OperationsModule {}
