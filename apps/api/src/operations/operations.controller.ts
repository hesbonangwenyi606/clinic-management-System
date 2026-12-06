import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  AppointmentDto,
  AppointmentStatusDto,
} from '../appointments/appointments.dto';
import { AppointmentsService } from '../appointments/appointments.service';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { ServiceAuthorized } from '../auth/service-authorized.decorator';
import {
  ExpenseDto,
  InvoiceDto,
  PaymentDto,
} from '../billing/billing-operations.dto';
import { BillingOperationsService } from '../billing/billing-operations.service';
import { CareDto, LabDto, ResultDto } from '../care/encounter-care.dto';
import { EncounterCareService } from '../care/encounter-care.service';
import { ListQuery } from '../common/pagination';
import {
  EmployeeMenuDto,
  ResetEmployeePasswordDto,
  StaffDto,
  StaffRoleDto,
  UpdateEmployeeDto,
  WorkspaceAccessDto,
} from '../employees/employees.dto';
import { EmployeesService } from '../employees/employees.service';
import {
  MovementDto,
  PrescriptionDto,
  StockDto,
} from '../inventory/medication-stock.dto';
import { MedicationStockService } from '../inventory/medication-stock.service';
import { PatientPortalService } from '../portal/patient-portal.service';
import { OperationalReportsService } from '../reports/operational-reports.service';
import { OperationsDirectoryService } from './operations-directory.service';
import { AuditQuery } from './audit-query';
@Controller('operations')
@ServiceAuthorized()
export class OperationsController {
  constructor(
    private readonly directory: OperationsDirectoryService,
    private readonly encounterCareService: EncounterCareService,
    private readonly medicationStockService: MedicationStockService,
    private readonly billingOperationsService: BillingOperationsService,
    private readonly appointmentsService: AppointmentsService,
    private readonly employeesService: EmployeesService,
    private readonly patientPortalService: PatientPortalService,
    private readonly operationalReportsService: OperationalReportsService,
  ) {}
  @Get('portal') portal(@CurrentUser() u: AuthenticatedUser) {
    return this.patientPortalService.portal(u);
  }
  @Post('expenses') expense(
    @Body() d: ExpenseDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.billingOperationsService.expense(d, u);
  }
  @Get('reports') async reports(
    @CurrentUser() u: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status') status?: string,
    @Query('department') department?: string,
    @Query('method') method?: string,
    @Query('export') exportIntent?: string,
  ) {
    const report = await this.operationalReportsService.reports(u, {
      from,
      to,
      status,
      department,
      method,
    });
    if (exportIntent === 'csv')
      await this.operationalReportsService.recordExportRetrieval(
        u,
        'FINANCIAL_CSV',
      );
    return report;
  }
  @Get('dashboard') dashboard(@CurrentUser() u: AuthenticatedUser) {
    return this.operationalReportsService.dashboard(u);
  }
  @Get('patient-flow') async patientFlow(
    @CurrentUser() u: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status') status?: string,
    @Query('export') exportIntent?: string,
  ) {
    const flow = await this.operationalReportsService.patientFlow(u, {
      from,
      to,
      status,
    });
    if (exportIntent === 'pdf')
      await this.operationalReportsService.recordExportRetrieval(
        u,
        'PATIENT_FLOW_PDF',
      );
    return flow;
  }
  @Get('role-access/:role') roleAccess(
    @Param('role') role: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.employeesService.roleAccess(role, u);
  }
  @Get('access/menus') workspaceAccess(@CurrentUser() u: AuthenticatedUser) {
    return this.employeesService.workspaceAccess(u);
  }
  @Patch('access/menus') updateWorkspaceAccess(
    @Body() d: WorkspaceAccessDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.employeesService.updateWorkspaceAccess(
      d.menuItems,
      u,
      d.labels,
      d.shortcuts,
    );
  }
  @Patch('role-access/:role') updateRoleAccess(
    @Param('role') role: string,
    @Body() d: EmployeeMenuDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.employeesService.updateRoleAccess(role, d.menuItems, u);
  }
  @Get('audit-events') auditEvents(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: AuditQuery,
  ) {
    return this.directory.auditEvents(user, query);
  }

  @Get('audit-events/:id') auditEvent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.directory.auditEvent(user, id);
  }

  @Get(':area') list(
    @Param('area') area: string,
    @CurrentUser() u: AuthenticatedUser,
    @Query() query: ListQuery,
  ) {
    return this.directory.list(area, u, query);
  }
  @Post('care') care(@Body() d: CareDto, @CurrentUser() u: AuthenticatedUser) {
    return this.encounterCareService.care(d, u);
  }
  @Post('labs') lab(@Body() d: LabDto, @CurrentUser() u: AuthenticatedUser) {
    return this.encounterCareService.lab(d, u);
  }
  @Post('labs/:id/result') result(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: ResultDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.encounterCareService.result(id, d.result, u);
  }
  @Post('stock') stock(
    @Body() d: StockDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.medicationStockService.stock(d, u);
  }
  @Post('stock/:id/movements') movement(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: MovementDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.medicationStockService.movement(id, d, u);
  }
  @Post('prescriptions') prescribe(
    @Body() d: PrescriptionDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.medicationStockService.prescribe(d, u);
  }
  @Post('prescriptions/:id/dispense') dispense(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.medicationStockService.dispense(id, u);
  }
  @Post('invoices') invoice(
    @Body() d: InvoiceDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.billingOperationsService.invoice(d, u);
  }
  @Post('invoices/:id/payments') payment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: PaymentDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.billingOperationsService.payment(id, d, u);
  }
  @Post('appointments') appointment(
    @Body() d: AppointmentDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.appointmentsService.appointment(d, u);
  }
  @Post('appointments/:id/status') appointmentStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: AppointmentStatusDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.appointmentsService.appointmentStatus(id, d.status, u);
  }
  @Header('Cache-Control', 'no-store')
  @Post('staff')
  staff(@Body() d: StaffDto, @CurrentUser() u: AuthenticatedUser) {
    return this.employeesService.staff(d, u);
  }
  @Patch('staff/:id') updateEmployee(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: UpdateEmployeeDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.employeesService.updateEmployee(id, d, u);
  }
  @Delete('staff/:id') deleteEmployee(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.employeesService.deleteEmployee(id, u);
  }
  @Header('Cache-Control', 'no-store')
  @Post('staff/:id/password')
  resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: ResetEmployeePasswordDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.employeesService.resetEmployeePassword(
      id,
      d.password,
      u,
      d.assisted,
    );
  }
  @Post('staff/:id/reactivate') reactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.employeesService.reactivate(id, u);
  }
  @Patch('staff/:id/menu') updateMenu(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: EmployeeMenuDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.employeesService.updateEmployeeMenu(id, d.menuItems, u);
  }
  @Post('staff/:id/role') updateRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: StaffRoleDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.employeesService.updateRole(id, d.roles ?? d.role ?? [], u);
  }
  @Post('staff/:id/deactivate') deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.employeesService.deactivate(id, u);
  }
}
