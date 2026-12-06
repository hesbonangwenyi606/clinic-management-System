import { Module } from '@nestjs/common';
import { AccountEmailService } from './account-email.service';

@Module({
  providers: [AccountEmailService],
  exports: [AccountEmailService],
})
export class AccountEmailModule {}
