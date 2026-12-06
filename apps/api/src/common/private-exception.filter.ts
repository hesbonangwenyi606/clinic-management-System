import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { requestCorrelation } from '../prisma/audit-event';

@Catch()
export class PrivateExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiRequest');
  private securityWindow = 0;
  private securityCount = 0;

  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const http = exception instanceof HttpException ? exception : undefined;
    const status = http?.getStatus() ?? 500;
    const correlationId = requestCorrelation.getStore();
    if (status >= 500) {
      this.logger.error({ status, correlationId });
    } else if ([401, 403, 429].includes(status)) {
      const window = Math.floor(Date.now() / 60_000);
      if (window !== this.securityWindow) {
        this.securityWindow = window;
        this.securityCount = 0;
      }
      if (this.securityCount++ < 30)
        this.logger.warn({ status, correlationId });
    }
    if (response.headersSent) return;
    const body = http?.getResponse();
    response.status(status).json(
      status >= 500 && status !== 503
        ? {
            statusCode: status,
            message: 'The request could not be completed.',
            correlationId,
          }
        : typeof body === 'object'
          ? { ...body, correlationId }
          : { statusCode: status, message: body, correlationId },
    );
  }
}
