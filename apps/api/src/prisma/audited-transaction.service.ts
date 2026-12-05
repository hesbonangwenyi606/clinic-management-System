import {
  ConflictException,
  Injectable,
  Module,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service';
import { AuthenticatedUser } from '../auth/auth.types';

@Injectable()
export class AuditedTransaction {
  constructor(private readonly db: PrismaService) {}
  async run<T>(
    user: AuthenticatedUser,
    action: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.db.$transaction(
        async (tx) => {
          const result = await work(tx);
          await tx.auditLog.create({
            data: {
              userId: user.sub,
              action,
              entityType: action.split('_')[0],
              entityId: (result as { id?: string }).id ?? user.sub,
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
