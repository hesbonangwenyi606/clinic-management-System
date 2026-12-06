import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { DistributedThrottler } from './distributed-throttler';

@Module({ providers: [DistributedThrottler], exports: [DistributedThrottler] })
class RateLimitStorageModule {}

@Module({
  imports: [
    RateLimitStorageModule,
    ThrottlerModule.forRootAsync({
      imports: [RateLimitStorageModule],
      inject: [DistributedThrottler],
      useFactory: (storage: DistributedThrottler) => ({
        storage,
        throttlers: [{ ttl: 60_000, limit: 100 }],
        generateKey: (context, tracker, name) => {
          const controller = context.getClass().name;
          const handler = context.getHandler().name;
          const request = context
            .switchToHttp()
            .getRequest<{ method: string }>();
          const strict =
            (controller === 'AuthController' &&
              request.method !== 'GET' &&
              handler !== 'logout') ||
            (controller === 'MpesaController' && request.method === 'POST');
          return `${strict ? 'strict' : 'regular'}:${controller}:${handler}:${name}:${tracker}`;
        },
      }),
    }),
  ],
  exports: [ThrottlerModule, RateLimitStorageModule],
})
export class RateLimitModule {}
