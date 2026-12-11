import { ConsoleLogger, LogLevel } from '@nestjs/common';

export class OperationalLogger extends ConsoleLogger {
  constructor(private readonly service: 'api' | 'worker') {
    super({ json: true });
  }

  protected getJsonLogObject(
    message: unknown,
    options: {
      context: string;
      logLevel: LogLevel;
      writeStreamType?: 'stdout' | 'stderr';
      errorStack?: unknown;
    },
  ) {
    const unexpectedError =
      message instanceof Error ||
      options.errorStack !== undefined ||
      (options.logLevel === 'error' && options.context !== 'ApiRequest');
    const revision = process.env.CMS_RELEASE_REVISION ?? '';
    return {
      ...super.getJsonLogObject(
        unexpectedError ? { category: 'unexpected-error' } : message,
        { context: options.context, logLevel: options.logLevel },
      ),
      service: this.service,
      environment: 'production',
      ...(/^[a-f0-9]{40}$/.test(revision) && { revision }),
    };
  }
}
