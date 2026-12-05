import { rolesFor } from '@cms/access';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { patientIdentitySelect } from '../visits/visit.projections';
import { AppointmentDto } from './appointments.dto';
import { appointmentSelect } from './appointments.projections';

import { OperationListQuery } from '../common/operation-list-query';
import { allowOperation } from '../auth/operations-access';
import { AuditedTransaction } from '../prisma/audited-transaction.service';
const patient = { select: patientIdentitySelect };

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditedTransaction,
  ) {}
  appointment(data: AppointmentDto, user: AuthenticatedUser) {
    allowOperation(user, 'appointments', rolesFor('appointments.create'));
    if (new Date(data.scheduledAt) <= new Date())
      throw new BadRequestException('Appointment must be in the future.');
    return this.audit.run(user, 'APPOINTMENT_BOOKED', async (tx) => {
      const patient = await tx.patient.findUnique({
        where: { id: data.patientId },
        select: { archivedAt: true },
      });
      if (!patient) throw new NotFoundException('Patient was not found.');
      if (patient.archivedAt)
        throw new BadRequestException(
          'Archived patients cannot book appointments.',
        );
      return tx.appointment.create({
        data: {
          ...data,
          scheduledAt: new Date(data.scheduledAt),
          createdBy: user.sub,
        },
        select: appointmentSelect,
      });
    });
  }
  appointmentStatus(id: string, status: string, user: AuthenticatedUser) {
    allowOperation(user, 'appointments', rolesFor('appointments.create'));
    return this.audit.run(user, 'APPOINTMENT_UPDATED', async (tx) => {
      const item = await tx.appointment.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('Appointment was not found.');
      if (item.status !== 'BOOKED')
        throw new ConflictException('Appointment is already closed.');
      return tx.appointment.update({
        where: { id },
        data: { status },
        select: appointmentSelect,
      });
    });
  }
  appointmentsList({ query, text, paged }: OperationListQuery) {
    if (
      query.status &&
      !['BOOKED', 'ATTENDED', 'CANCELLED'].includes(query.status)
    )
      throw new BadRequestException('Invalid appointment status.');
    return this.db.appointment.findMany({
      where: {
        status: query.status,
        ...(text
          ? {
              patient: {
                OR: [
                  { firstName: text },
                  { lastName: text },
                  { patientNumber: text },
                ],
              },
            }
          : {}),
      },
      select: { ...appointmentSelect, patient },
      orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
      ...paged,
    });
  }
}
