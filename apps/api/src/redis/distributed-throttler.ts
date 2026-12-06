import { createHmac, randomUUID } from 'node:crypto';
import {
  HttpException,
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { limitAccount } from '../auth/auth-rate-limit';
import { redisClient, redisConfiguration } from './redis-config';

const increment = `
local blocked = redis.call('PTTL', KEYS[2])
if blocked > 0 then
  return {tonumber(ARGV[2]) + 1, blocked, 1, blocked}
end
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - ttl)
local count = redis.call('ZCARD', KEYS[1])
if count >= limit then
  local wait = tonumber(ARGV[3])
  if wait > 0 then
    redis.call('SET', KEYS[2], '1', 'PX', wait)
    redis.call('DEL', KEYS[1])
  else
    local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
    wait = tonumber(oldest[2]) + ttl - now
  end
  return {count + 1, wait, 1, wait}
end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], ttl)
return {count + 1, ttl, 0, 0}
`;

@Injectable()
export class DistributedThrottler implements ThrottlerStorage, OnModuleDestroy {
  private readonly config = redisConfiguration();
  private readonly redis = this.config && redisClient(this.config, 'http');
  private readonly local = new ThrottlerStorageService();

  async increment(
    key: string,
    ttl: number,
    limit: number,
    block: number,
    name: string,
  ) {
    if (!this.redis || !this.config)
      return this.local.increment(key, ttl, limit, block, name);
    const [category, ...parts] = key.split(':');
    const opaque = createHmac('sha256', process.env.JWT_SECRET!)
      .update(parts.join(':'))
      .digest('hex');
    const prefix = `${this.config.namespace}:limit:{${opaque}}`;
    try {
      const [totalHits, expires, isBlocked, blockedFor] =
        (await this.redis.eval(
          increment,
          2,
          `${prefix}:hits`,
          `${prefix}:block`,
          ttl,
          limit,
          block,
          randomUUID(),
        )) as [number, number, number, number];
      return {
        totalHits,
        timeToExpire: Math.ceil(expires / 1000),
        isBlocked: Boolean(isBlocked),
        timeToBlockExpire: Math.ceil(blockedFor / 1000),
      };
    } catch {
      if (category === 'strict')
        throw new ServiceUnavailableException(
          'This operation is temporarily unavailable.',
        );
      return this.local.increment(key, ttl, limit, block, name);
    }
  }

  async limitAccount(
    purpose: string,
    identifier: string,
    limit: number,
    windowMs: number,
  ) {
    if (!this.config) return limitAccount(purpose, identifier, limit, windowMs);
    const result = await this.increment(
      `strict:account:${purpose}:${identifier.trim().toLowerCase()}`,
      windowMs,
      limit,
      0,
      purpose,
    );
    if (result.isBlocked)
      throw new HttpException('Too many attempts. Try again later.', 429);
  }

  onModuleDestroy() {
    this.redis?.disconnect();
    this.local.onApplicationShutdown();
  }
}
