import { rolesFor } from '@cms/access';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { operationalVisitSelect } from '../visits/visit.projections';
import { ExpenseDto, InvoiceDto, PaymentDto } from './billing-operations.dto';
import { invoiceSelect, paymentSelect } from './billing-operations.projections';

import { OperationListQuery } from '../common/operation-list-query';
import { allowOperation } from '../auth/operations-access';
import { AuditedTransaction } from '../prisma/audited-transaction.service';
import { openVisit } from '../visits/open-visit';

@Injectable()
export class BillingOperationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditedTransaction,
  ) {}
  invoice(data: InvoiceDto, user: AuthenticatedUser) {
    allowOperation(user, 'invoices', rolesFor('invoices.create'));
    return this.audit.run(user, 'INVOICE_CREATED', async (tx) => {
      await openVisit(tx, data.visitId);
      return tx.invoice.create({
        data: { ...data, createdBy: user.sub },
        select: invoiceSelect,
      });
    });
  }
  payment(id: string, data: PaymentDto, user: AuthenticatedUser) {
    allowOperation(user, 'invoices', rolesFor('invoices.payment'));
    return this.audit.run(user, 'PAYMENT_RECORDED', async (tx) => {
      const invoice = await tx.invoice.findUnique({
        where: { id },
        include: {
          payments: { where: { reversal: null } },
          mpesaAttempt: true,
        },
      });
      if (!invoice) throw new NotFoundException('Invoice was not found.');
      if (invoice.mpesaAttempt)
        throw new BadRequestException(
          'Consultation STK payments cannot be recorded manually. Reconcile the M-Pesa request first.',
        );
      const paid = invoice.payments.reduce((sum, p) => sum + p.amountCents, 0);
      if (paid + data.amountCents > invoice.amountCents)
        throw new BadRequestException('Payment exceeds outstanding balance.');
      return tx.payment.create({
        data: {
          ...data,
          reference: data.reference.trim(),
          invoiceId: id,
          recordedBy: user.sub,
        },
        select: paymentSelect,
      });
    });
  }
  expense(data: ExpenseDto, user: AuthenticatedUser) {
    allowOperation(user, 'expenses');
    if (!data.description.trim() || !data.reference.trim())
      throw new BadRequestException('Description and reference are required.');
    if (new Date(data.incurredAt) > new Date())
      throw new BadRequestException('Expense date cannot be in the future.');
    return this.audit.run(user, 'EXPENSE_RECORDED', (tx) =>
      tx.expense.create({
        data: {
          ...data,
          description: data.description.trim(),
          reference: data.reference.trim(),
          incurredAt: new Date(data.incurredAt),
          recordedBy: user.sub,
        },
      }),
    );
  }
  invoicesList({ orderBy, visitWhere, paged }: OperationListQuery) {
    return this.db.invoice.findMany({
      where: visitWhere,
      select: {
        ...invoiceSelect,
        visit: { select: operationalVisitSelect },
        payments: {
          select: {
            ...paymentSelect,
            reversal: { select: { reason: true } },
          },
        },
        mpesaAttempt: { select: { status: true, message: true } },
      },
      orderBy,
      ...paged,
    });
  }
  expensesList({ orderBy, text, paged }: OperationListQuery) {
    return this.db.expense.findMany({
      where: text
        ? { OR: [{ description: text }, { reference: text }] }
        : undefined,
      orderBy,
      ...paged,
    });
  }
}
