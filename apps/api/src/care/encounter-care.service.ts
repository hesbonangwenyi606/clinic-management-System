import { careDepartmentsFor, rolesFor } from '@cms/access';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { assignedRoles, AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { operationalVisitSelect } from '../visits/visit.projections';
import { CareDto, LabDto } from './encounter-care.dto';
import {
  amendmentSelect,
  careEntrySelect,
  labOrderSelect,
} from './encounter-care.projections';

import { OperationListQuery } from '../common/operation-list-query';
import { allowOperation } from '../auth/operations-access';
import { AuditedTransaction } from '../prisma/audited-transaction.service';
import { openVisit } from '../visits/open-visit';

const amendments = {
  orderBy: { createdAt: 'asc' as const },
  select: amendmentSelect,
};

@Injectable()
export class EncounterCareService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditedTransaction,
  ) {}
  care(data: CareDto, user: AuthenticatedUser) {
    allowOperation(
      user,
      'care',
      rolesFor('care.' + data.department.toLowerCase()),
    );
    if (!data.summary.trim())
      throw new BadRequestException('Summary is required.');
    if (
      Object.keys(data.details).length > 30 ||
      JSON.stringify(data.details).length > 12000 ||
      Object.values(data.details).some(
        (v) => typeof v !== 'string' && typeof v !== 'number',
      )
    )
      throw new BadRequestException('Invalid care details.');
    const ranges = new Map<string, [number, number?]>([
      ['temperature', [25, 45]],
      ['systolic', [30, 300]],
      ['diastolic', [10, 200]],
      ['pulse', [10, 300]],
      ['weight', [0.1, 700]],
      ['oxygen', [1, 100]],
      ['respiratoryRate', [0]],
      ['height', [0.1]],
      ['rbs', [0]],
    ]);
    const fields: Record<string, string[]> = {
      TRIAGE: [...ranges.keys()],
      CLINICAL: ['diagnosis', 'plan'],
      RECOVERY: ['observation'],
      CATERING: ['diet', 'restrictions'],
    };
    if (
      Object.keys(data.details).some(
        (key) => !fields[data.department].includes(key),
      )
    )
      throw new BadRequestException('Unknown care detail.');
    for (const [key, value] of Object.entries(data.details)) {
      if (data.department === 'TRIAGE') {
        const [min, max = Infinity] = ranges.get(key)!;
        if (
          typeof value !== 'number' ||
          !Number.isFinite(value) ||
          value < min ||
          value > max ||
          (key === 'respiratoryRate' && !Number.isInteger(value))
        ) {
          throw new BadRequestException(
            'Vital signs are outside the supported input range.',
          );
        }
      } else if (typeof value !== 'string')
        throw new BadRequestException('Care details must be text.');
    }
    return this.audit.run(user, 'CARE_RECORDED', async (tx) => {
      await openVisit(tx, data.visitId);
      return tx.careEntry.create({
        data: {
          ...data,
          summary: data.summary.trim(),
          details: data.details as Prisma.InputJsonObject,
          recordedBy: user.sub,
        },
        select: careEntrySelect,
      });
    });
  }
  lab(data: LabDto, user: AuthenticatedUser) {
    allowOperation(user, 'labs', rolesFor('labs.create'));
    return this.audit.run(user, 'LAB_REQUESTED', async (tx) => {
      await openVisit(tx, data.visitId);
      return tx.labOrder.create({
        data: { ...data, requestedBy: user.sub },
        select: labOrderSelect,
      });
    });
  }
  result(id: string, result: string, user: AuthenticatedUser) {
    allowOperation(user, 'labs', rolesFor('labs.result'));
    return this.audit.run(user, 'LAB_RESULTED', async (tx) => {
      const order = await tx.labOrder.findUnique({ where: { id } });
      if (!order) throw new NotFoundException('Lab order was not found.');
      if (order.status !== 'REQUESTED')
        throw new ConflictException('This order already has a final result.');
      return tx.labOrder.update({
        where: { id },
        data: {
          result,
          status: 'RESULTED',
          resultedBy: user.sub,
          resultedAt: new Date(),
        },
        select: labOrderSelect,
      });
    });
  }
  careList(
    { query, orderBy, visitWhere, paged }: OperationListQuery,
    user: AuthenticatedUser,
  ) {
    const departments = careDepartmentsFor(assignedRoles(user));
    if (query.department && !departments.includes(query.department))
      throw new ForbiddenException('Department is unavailable.');
    return this.db.careEntry.findMany({
      where: {
        ...visitWhere,
        department: query.department ?? { in: departments },
      },
      select: {
        ...careEntrySelect,
        visit: { select: operationalVisitSelect },
        amendments,
      },
      orderBy,
      ...paged,
    });
  }
  labsList({ query, orderBy, visitWhere, paged }: OperationListQuery) {
    if (query.status && !['REQUESTED', 'RESULTED'].includes(query.status))
      throw new BadRequestException('Invalid laboratory status.');
    return this.db.labOrder.findMany({
      where: { ...visitWhere, status: query.status },
      select: {
        ...labOrderSelect,
        visit: { select: operationalVisitSelect },
        amendments,
      },
      orderBy,
      ...paged,
    });
  }
}
