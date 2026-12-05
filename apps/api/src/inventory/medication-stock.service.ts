import { rolesFor } from '@cms/access';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { operationalVisitSelect } from '../visits/visit.projections';
import { MovementDto, PrescriptionDto, StockDto } from './medication-stock.dto';
import { prescriptionSelect } from './medication-stock.projections';

import { OperationListQuery } from '../common/operation-list-query';
import { allowOperation } from '../auth/operations-access';
import { AuditedTransaction } from '../prisma/audited-transaction.service';
import { openVisit } from '../visits/open-visit';

@Injectable()
export class MedicationStockService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditedTransaction,
  ) {}
  stock(data: StockDto, user: AuthenticatedUser) {
    allowOperation(user, 'stock', rolesFor('stock.create'));
    if (new Date(data.expiresAt) <= new Date())
      throw new BadRequestException(
        'New stock must have a future expiry date.',
      );
    return this.audit.run(user, 'STOCK_CREATED', (tx) =>
      tx.stockItem.create({
        data: {
          ...data,
          expiresAt: new Date(data.expiresAt),
          movements: {
            create: {
              quantity: data.quantity,
              reason: 'Opening balance',
              recordedBy: user.sub,
            },
          },
        },
      }),
    );
  }
  movement(id: string, data: MovementDto, user: AuthenticatedUser) {
    allowOperation(user, 'stock', rolesFor('stock.create'));
    if (!data.quantity)
      throw new BadRequestException('Quantity must not be zero.');
    return this.audit.run(user, 'STOCK_ADJUSTED', async (tx) => {
      const item = await tx.stockItem.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('Stock item was not found.');
      if (item.quantity + data.quantity < 0)
        throw new BadRequestException('Insufficient stock.');
      await tx.stockItem.update({
        where: { id },
        data: { quantity: { increment: data.quantity } },
      });
      return tx.stockMovement.create({
        data: { stockItemId: id, ...data, recordedBy: user.sub },
        omit: { prescriptionId: true },
      });
    });
  }
  prescribe(data: PrescriptionDto, user: AuthenticatedUser) {
    allowOperation(user, 'prescriptions', rolesFor('prescriptions.create'));
    return this.audit.run(user, 'PRESCRIPTION_CREATED', async (tx) => {
      await openVisit(tx, data.visitId);
      const stock = await tx.stockItem.findUnique({
        where: { id: data.stockItemId },
      });
      if (!stock) throw new NotFoundException('Medicine batch was not found.');
      if (stock.expiresAt <= new Date() || stock.quantity < data.quantity)
        throw new BadRequestException('Stock is expired or insufficient.');
      return tx.prescription.create({
        data: { ...data, prescribedBy: user.sub },
        select: prescriptionSelect,
      });
    });
  }
  dispense(id: string, user: AuthenticatedUser) {
    allowOperation(user, 'prescriptions', rolesFor('prescriptions.dispense'));
    return this.audit.run(user, 'PRESCRIPTION_DISPENSED', async (tx) => {
      const rx = await tx.prescription.findUnique({
        where: { id },
        include: { stockItem: true },
      });
      if (!rx) throw new NotFoundException('Prescription was not found.');
      if (rx.dispensedAt)
        throw new ConflictException('Prescription already dispensed.');
      await openVisit(tx, rx.visitId);
      if (
        rx.stockItem.expiresAt <= new Date() ||
        rx.stockItem.quantity < rx.quantity
      )
        throw new BadRequestException('Stock is expired or insufficient.');
      await tx.stockItem.update({
        where: { id: rx.stockItemId },
        data: { quantity: { decrement: rx.quantity } },
      });
      await tx.stockMovement.create({
        data: {
          stockItemId: rx.stockItemId,
          prescriptionId: rx.id,
          quantity: -rx.quantity,
          reason: `Prescription ${id}`,
          recordedBy: user.sub,
        },
      });
      return tx.prescription.update({
        where: { id },
        data: { dispensedAt: new Date(), dispensedBy: user.sub },
        select: prescriptionSelect,
      });
    });
  }
  stockList({ query, text, paged }: OperationListQuery) {
    if (query.status && query.status !== 'AVAILABLE')
      throw new BadRequestException('Invalid stock status.');
    return this.db.stockItem.findMany({
      where: {
        ...(text ? { OR: [{ name: text }, { batch: text }] } : {}),
        ...(query.status === 'AVAILABLE'
          ? { quantity: { gt: 0 }, expiresAt: { gt: new Date() } }
          : {}),
      },
      orderBy: [{ name: 'asc' }, { expiresAt: 'asc' }, { id: 'asc' }],
      ...paged,
    });
  }
  movementsList({ orderBy, text, paged }: OperationListQuery) {
    return this.db.stockMovement.findMany({
      where: text
        ? { stockItem: { OR: [{ name: text }, { batch: text }] } }
        : undefined,
      omit: { prescriptionId: true },
      include: { stockItem: true },
      orderBy,
      ...paged,
    });
  }
  prescriptionsList({ query, orderBy, visitWhere, paged }: OperationListQuery) {
    if (query.status && !['PENDING', 'DISPENSED'].includes(query.status))
      throw new BadRequestException('Invalid prescription status.');
    return this.db.prescription.findMany({
      where: {
        ...visitWhere,
        dispensedAt:
          query.status === 'PENDING'
            ? null
            : query.status === 'DISPENSED'
              ? { not: null }
              : undefined,
      },
      select: {
        ...prescriptionSelect,
        visit: { select: operationalVisitSelect },
        stockItem: { select: { name: true } },
      },
      orderBy,
      ...paged,
    });
  }
}
