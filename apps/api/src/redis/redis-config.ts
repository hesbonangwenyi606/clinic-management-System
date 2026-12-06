import Redis, { RedisOptions } from 'ioredis';

export function boundedInteger(
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < minimum || value > maximum)
    throw new Error(
      `${name} must be an integer from ${minimum} to ${maximum}.`,
    );
  return value;
}

export function redisConfiguration() {
  const uri = process.env.CMS_REDIS_URL;
  if (!uri) return undefined;
  let url: URL;
  try {
    url = new URL(uri);
    if (
      !['redis:', 'rediss:'].includes(url.protocol) ||
      !url.hostname ||
      url.search ||
      url.hash ||
      !/^\/?(?:[0-9]|1[0-5])?$/.test(url.pathname) ||
      (url.port && (Number(url.port) < 1 || Number(url.port) > 65535))
    )
      throw new Error();
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
  } catch {
    throw new Error('CMS_REDIS_URL must be a valid redis or rediss URL.');
  }
  const namespace = process.env.CMS_REDIS_NAMESPACE;
  if (!namespace || !/^[a-z][a-z0-9_-]{2,47}$/.test(namespace))
    throw new Error(
      'CMS_REDIS_NAMESPACE must be a stable environment identifier.',
    );
  return { uri, namespace };
}

export function redisClient(
  config: NonNullable<ReturnType<typeof redisConfiguration>>,
  purpose: 'http' | 'producer' | 'worker',
) {
  const requestPath = purpose !== 'worker';
  const options: RedisOptions = {
    connectTimeout: boundedInteger(
      'CMS_REDIS_CONNECT_TIMEOUT_MS',
      1000,
      100,
      5000,
    ),
    maxRetriesPerRequest: requestPath ? 1 : null,
    enableOfflineQueue: !requestPath,
    retryStrategy: (attempt) => Math.min(attempt * 150, 3000),
    ...(requestPath && {
      commandTimeout: boundedInteger(
        'CMS_REDIS_COMMAND_TIMEOUT_MS',
        500,
        100,
        3000,
      ),
    }),
  };
  // Consumers report contextual, sanitized failures; never print connection errors.
  return new Redis(config.uri, options).on('error', () => undefined);
}
