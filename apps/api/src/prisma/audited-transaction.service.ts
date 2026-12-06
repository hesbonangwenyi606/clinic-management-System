import {
  ConflictException,
  Injectable,
  Module,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PrismaService } from './prisma.service';
import { auditContext } from './audit-event';
import { AuthenticatedUser } from '../auth/auth.types';

@Injectable()
export class AuditedTransaction {
  constructor(private readonly db: PrismaService) {}
  async run<T>(
    user: AuthenticatedUser,
    action: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    describe?: (result: T) => {
      entityType?: string;
      entityId?: string;
      patientId?: string;
      changedFields?: string[];
      previousRoles?: UserRole[];
      resultingRoles?: UserRole[];
    },
  ): Promise<T> {
    try {
      return await this.db.$transaction(
        async (tx) => {
          const result = await work(tx);
          await tx.auditLog.create({
            data: {
              ...auditContext(user.role === 'PATIENT' ? 'PATIENT' : 'EMPLOYEE'),
              userId: user.sub,
              action,
              entityType: action.split('_')[0],
              entityId: (result as { id?: string } | null)?.id ?? user.sub,
              ...describe?.(result),
            },
          });
          return result;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002')
          throw new ConflictException(
            'A record with this reference already exists.',
          );
        if (error.code === 'P2003' || error.code === 'P2025')
          throw new NotFoundException('The referenced record was not found.');
        if (error.code === 'P2034')
          throw new ConflictException(
            'Another user changed this record. Refresh and try again.',
          );
      }
      throw error;
    }
  }
}

@Module({ providers: [AuditedTransaction], exports: [AuditedTransaction] })
export class AuditedTransactionModule {}
