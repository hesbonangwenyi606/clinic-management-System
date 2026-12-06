import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { AuditedTransaction } from '../prisma/audited-transaction.service';
import { PrismaService } from '../prisma/prisma.service';
import { encodePatientExport, exportPatientSelect } from './patient-export';
import {
  OpenPrivacyRequest,
  PatientExportQuery,
  ReviewPrivacyRequest,
  ReviewStatus,
} from './privacy.dto';

const pageSize = 25;

@Injectable()
export class PrivacyService {
  constructor(
    private readonly db: PrismaService,
    private readonly transactions: AuditedTransaction,
  ) {}

  async list(patientId: string, after?: string) {
    const patient = await this.requirePatient(this.db, patientId);
    const cursor = after
      ? await this.db.privacyRequest.findFirst({
          where: { id: after, patientId },
          select: { receivedAt: true, id: true },
        })
      : null;
    if (after && !cursor)
      throw new BadRequestException('Invalid request cursor.');
    const results = await this.db.privacyRequest.findMany({
      where: {
        patientId,
        ...(cursor && {
          OR: [
            { receivedAt: { lt: cursor.receivedAt } },
            { receivedAt: cursor.receivedAt, id: { lt: cursor.id } },
          ],
        }),
      },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      take: pageSize + 1,
    });
    const items = results.slice(0, pageSize);
    return {
      patient,
      items,
      next: results.length > pageSize ? items.at(-1)?.id : null,
    };
  }

  open(patientId: string, input: OpenPrivacyRequest, user: AuthenticatedUser) {
    return this.transactions.run(
      user,
      'PRIVACY_REQUEST_OPENED',
      async (tx) => {
        await this.requirePatient(tx, patientId);
        return tx.privacyRequest.create({
          data: { patientId, category: input.category, receivedById: user.sub },
        });
      },
      (request) => ({
        entityType: 'PrivacyRequest',
        patientId: request.patientId,
      }),
    );
  }

  review(
    requestId: string,
    input: ReviewPrivacyRequest,
    user: AuthenticatedUser,
  ) {
    return this.transactions.run(
      user,
      'PRIVACY_REQUEST_REVIEWED',
      async (tx) => {
        const current = await tx.privacyRequest.findUnique({
          where: { id: requestId },
        });
        if (!current)
          throw new NotFoundException('Privacy request was not found.');
        if (current.completedAt)
          throw new ConflictException(
            'This privacy request already has a final decision.',
          );

        const final = input.status !== ReviewStatus.IN_REVIEW;
        const resolutionSummary = input.resolutionSummary?.trim();
        const identityVerifiedAt =
          current.identityVerifiedAt ??
          (input.identityVerified ? new Date() : null);
        if (final && !resolutionSummary)
          throw new BadRequestException(
            'Record a resolution summary before closing the request.',
          );
        if (!final && resolutionSummary)
          throw new BadRequestException(
            'Record a resolution summary when closing the request.',
          );
        if (input.status === ReviewStatus.COMPLETED && !identityVerifiedAt)
          throw new BadRequestException(
            'Verify identity before completing the request.',
          );

        return tx.privacyRequest.update({
          where: { id: requestId },
          data: {
            status: input.status,
            reviewedById: user.sub,
            identityVerifiedAt,
            resolutionSummary: final ? resolutionSummary : null,
            completedAt: final ? new Date() : null,
          },
        });
      },
      (request) => ({
        entityType: 'PrivacyRequest',
        patientId: request.patientId,
      }),
    );
  }

  async export(
    patientId: string,
    range: PatientExportQuery,
    user: AuthenticatedUser,
  ) {
    const { json } = await this.transactions.run(
      user,
      'PATIENT_DATA_EXPORT_GENERATED',
      async (tx) => {
        const patient = await tx.patient.findUnique({
          where: { id: patientId },
          select: exportPatientSelect(range),
        });
        if (!patient) throw new NotFoundException('Patient was not found.');
        return { id: patientId, json: encodePatientExport(patient, range) };
      },
      () => ({ entityType: 'Patient', patientId }),
    );
    return json;
  }

  private async requirePatient(tx: Prisma.TransactionClient, id: string) {
    const patient = await tx.patient.findUnique({
      where: { id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        patientNumber: true,
        archivedAt: true,
      },
    });
    if (!patient) throw new NotFoundException('Patient was not found.');
    return patient;
  }
}
