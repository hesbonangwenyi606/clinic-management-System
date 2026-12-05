import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

export async function openVisit(tx: Prisma.TransactionClient, id: string) {
  const record = await tx.visit.findUnique({ where: { id } });
  if (!record) throw new NotFoundException('Visit was not found.');
  if (record.archivedAt) throw new ConflictException('Visit is archived.');
  if (['COMPLETED', 'DISCHARGED', 'CANCELLED'].includes(record.status))
    throw new BadRequestException('This visit is closed.');
  return record;
}
