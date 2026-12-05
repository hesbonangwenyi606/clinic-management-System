import { ADMIN_ROLES, canPerform, rolesFor } from '@cms/access';
import {
  Controller,
  BadRequestException,
  ForbiddenException,
  Patch,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Body,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../auth/current-user.decorator';
import { assignedRoles, AuthenticatedUser } from '../auth/auth.types';
import { Roles } from '../auth/roles.decorator';
import {
  CreatePatientDto,
  UnpaidConsultationDto,
} from './dto/create-patient.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';
import { PatientsService } from './patients.service';

@Controller('patients')
export class PatientsController {
  constructor(private readonly patients: PatientsService) {}

  @Get()
  @Roles(...(rolesFor('patients.read') as UserRole[]))
  list(
    @Query('search') search: string | undefined,
    @Query('page') page: string | undefined,
    @Query('pageSize') pageSize: string | undefined,
  ) {
    return this.patients.list(search, page, pageSize);
  }

  @Get('reconciliation-directory')
  @Roles(...(rolesFor('reports.read') as UserRole[]))
  async reconciliationDirectory(@Query('search') search?: string) {
    if (
      typeof search !== 'string' ||
      search.trim().length < 2 ||
      search.length > 100
    )
      throw new BadRequestException('Enter a patient number or name.');
    const { items } = await this.patients.list(search, '1', '20');
    return {
      items: items.map(
        ({ id, patientNumber, firstName, lastName, dateOfBirth }) => ({
          id,
          patientNumber,
          firstName,
          lastName,
          dateOfBirth,
        }),
      ),
    };
  }

  @Get('summary')
  @Roles(...(rolesFor('patients.read') as UserRole[]))
  summary() {
    return this.patients.summary();
  }

  @Get('reception-alerts')
  @Header('Cache-Control', 'no-store')
  @Roles(...(ADMIN_ROLES as UserRole[]))
  receptionAlerts(
    @CurrentUser() user: AuthenticatedUser,
    @Query('after') after?: string,
    @Query('afterId', new ParseUUIDPipe({ optional: true })) afterId?: string,
  ) {
    return this.patients.receptionAlerts(user.sub, after, afterId);
  }

  @Get(':id')
  @Roles(...(rolesFor('patients.read') as UserRole[]))
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const roles = assignedRoles(user);
    const chart = canPerform(roles, 'visits.chart');
    return this.patients.get(id, user.sub, {
      payments: canPerform(roles, 'invoices.read'),
      visitReason: chart,
      medicalAlerts: chart && canPerform(roles, 'patients.update'),
    });
  }

  @Post('unpaid-consultation')
  @Roles(...(rolesFor('patients.create') as UserRole[]))
  unpaidConsultation(
    @Body() body: UnpaidConsultationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!canPerform(assignedRoles(user), 'visits.create'))
      throw new ForbiddenException();
    return this.patients.unpaidConsultation(body, user.sub);
  }

  @Post()
  @Roles(...(rolesFor('patients.create') as UserRole[]))
  create(
    @Body() body: CreatePatientDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.patients.create(body, user.sub);
  }
  @Patch(':id')
  @Roles(...(rolesFor('patients.update') as UserRole[]))
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdatePatientDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const roles = assignedRoles(user);
    return this.patients.update(
      id,
      body,
      user.sub,
      canPerform(roles, 'visits.chart') && canPerform(roles, 'patients.update'),
    );
  }

  @Delete(':id')
  @Roles(...(rolesFor('patients.delete') as UserRole[]))
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.patients.remove(id, user.sub);
  }
}
