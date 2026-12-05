import { BadRequestException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { ListQuery, pagination } from './pagination';

export function operationListQuery(query: ListQuery) {
  const { skip, take, search } = pagination(query);
  if (query.visitId !== undefined && !isUUID(query.visitId))
    throw new BadRequestException('Invalid visit ID.');
  const orderBy = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
  const text = search
    ? { contains: search, mode: 'insensitive' as const }
    : undefined;
  const visitSearch = text
    ? {
        OR: [
          { visitNumber: text },
          {
            patient: {
              OR: [
                { firstName: text },
                { lastName: text },
                { patientNumber: text },
              ],
            },
          },
        ],
      }
    : undefined;
  const visitWhere = {
    visitId: query.visitId,
    ...(visitSearch ? { visit: visitSearch } : {}),
  };
  const paged = { skip, take };

  return { query, orderBy, text, visitWhere, paged };
}
export type OperationListQuery = ReturnType<typeof operationListQuery>;
