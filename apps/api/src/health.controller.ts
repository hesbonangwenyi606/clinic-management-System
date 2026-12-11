import {
  Controller,
  Get,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Public } from './auth/public.decorator';
import { PrismaService } from './prisma/prisma.service';
import { Request, Response } from 'express';
import {
  databaseReadinessFailure,
  metricsAuthorized,
  renderMetrics,
} from './health/operational-metrics';

@Controller('health')
export class HealthController {
  constructor(private readonly db: PrismaService) {}
  private pendingReadiness?: Promise<void>;

  @Public() @Get('live') live() {
    return { status: 'ok' };
  }
  @Public() @Get('ready') async ready() {
    try {
      this.pendingReadiness ??= this.checkDatabase();
      await this.pendingReadiness;
      return { status: 'ready' };
    } catch {
      databaseReadinessFailure();
      throw new ServiceUnavailableException('Database is unavailable.');
    }
  }

  private checkDatabase() {
    let deadline: ReturnType<typeof setTimeout>;
    const probe = Promise.resolve(this.db.$queryRaw`SELECT 1`).finally(() => {
      this.pendingReadiness = undefined;
    });
    return Promise.race([
      probe,
      new Promise((_, reject) => {
        deadline = setTimeout(() => reject(new Error('timeout')), 2500);
      }),
    ])
      .then(() => undefined)
      .finally(() => clearTimeout(deadline));
  }
  @Public() @Get('metrics') metrics(
    @Req() request: Request,
    @Res() response: Response,
  ) {
    if (!metricsAuthorized(request.header('authorization'))) {
      response.status(404).end();
      return;
    }
    response
      .type('text/plain; version=0.0.4; charset=utf-8')
      .send(renderMetrics());
  }
}
