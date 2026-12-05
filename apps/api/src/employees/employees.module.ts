import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditedTransactionModule } from '../prisma/audited-transaction.service';
import { EmployeesService } from './employees.service';

@Module({
  imports: [AuthModule, AuditedTransactionModule],
  providers: [EmployeesService],
  exports: [EmployeesService],
})
export class EmployeesModule {}
