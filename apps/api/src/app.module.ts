import { OperationsModule } from './operations/operations.module';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { RolesGuard } from './auth/roles.guard';
import { PatientsModule } from './patients/patients.module';
import { PrismaModule } from './prisma/prisma.module';
import { VisitsModule } from './visits/visits.module';
import { WorkflowsModule } from './workflows/workflows.module';
import { HealthController } from './health.controller';
import { MpesaModule } from './mpesa/mpesa.module';
import { PrivacyModule } from './privacy/privacy.module';
import { RateLimitModule } from './redis/rate-limit.module';

@Module({
  controllers: [HealthController],
  imports: [
    RateLimitModule,
    PrismaModule,
    AuthModule,
    PatientsModule,
    VisitsModule,
    OperationsModule,
    WorkflowsModule,
    MpesaModule,
    PrivacyModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
