'use strict';

const assert = require('node:assert/strict');
const { execFile, spawn } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const path = require('node:path');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const { Redis } = require('ioredis');
const { DistributedThrottler } = require('../dist/redis/distributed-throttler');

assert.equal(process.env.CMS_TEST_DATABASE, 'true');
const database = new URL(process.env.DATABASE_URL);
const redis = new URL(process.env.CMS_REDIS_URL);
for (const url of [database, redis])
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
assert.match(database.pathname, /_test$/);
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.MPESA_ENVIRONMENT, 'disabled');

const namespace = 'limit-test-' + randomBytes(6).toString('hex');
const control = process.env.CMS_TEST_REDIS_CONTROL;
if (control) assert.ok(path.isAbsolute(control));
process.env.CMS_REDIS_NAMESPACE = namespace;
process.env.JWT_SECRET = randomBytes(48).toString('hex');
process.env.CMS_MFA_KEY = randomBytes(32).toString('hex');
process.env.CMS_BACKGROUND_JOBS = 'false';

const ports = [55483, 55484];
const servers = [];
const origin = 'http://localhost:3000';
const run = promisify(execFile);
const address = (index) => `http://127.0.0.1:${ports[index]}/api/v1`;

async function ready(index) {
  for (let tries = 0; tries < 80; tries++) {
    if (servers[index].exitCode !== null) break;
    const response = await fetch(address(index) + '/health/ready', {
      signal: AbortSignal.timeout(2000),
    }).catch(() => undefined);
    if (response?.ok) return;
    await delay(200);
  }
  assert.fail('Synthetic API did not reach readiness.');
}

async function post(index, route, email) {
  return fetch(address(index) + '/auth/' + route, {
    method: 'POST',
    body: JSON.stringify({ email }),
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(2500),
  });
}

async function main() {
  const client = new Redis(process.env.CMS_REDIS_URL, {
    commandTimeout: 1000,
  }).on('error', () => undefined);
  const first = new DistributedThrottler();
  const second = new DistributedThrottler();
  try {
    await client.ping();
    for (const port of ports) {
      servers.push(
        spawn(process.execPath, [path.resolve(__dirname, '../dist/main.js')], {
          stdio: 'ignore',
          env: {
            ...process.env,
            CMS_API_PORT: String(port),
            CMS_WEB_ORIGIN: origin,
          },
        }),
      );
    }
    await Promise.all(ports.map((_, index) => ready(index)));

    const email = 'unknown-' + randomUUID() + '@example.test';
    const recovery = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        post(index % 2, 'password-recovery', email),
      ),
    );
    assert.equal(recovery.filter(({ status }) => status === 201).length, 3);
    assert.equal(recovery.filter(({ status }) => status === 429).length, 5);
    for (const response of recovery.filter(({ status }) => status === 201))
      assert.deepEqual(await response.json(), { accepted: true });
    assert.equal((await post(1, 'invitation/resend', email)).status, 201);
    console.log(
      'PASS two independent API instances share normalized account limits and preserve generic responses',
    );

    const key = 'strict:test:' + randomUUID();
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, index) =>
        (index % 2 ? first : second).increment(key, 500, 7, 0, 'integration'),
      ),
    );
    assert.equal(results.filter(({ isBlocked }) => !isBlocked).length, 7);
    await delay(550);
    assert.equal(
      (await first.increment(key, 500, 7, 0, 'integration')).isBlocked,
      false,
    );
    const [, keys] = await client.scan(
      '0',
      'MATCH',
      namespace + ':limit:*',
      'COUNT',
      500,
    );
    assert.ok(keys.length > 0);
    assert.ok(keys.every((key) => !key.includes('@') && !key.includes(email)));
    assert.ok(
      (await Promise.all(keys.map((key) => client.pttl(key)))).every(
        (ttl) => ttl !== -1,
      ),
    );
    console.log(
      'PASS Redis increments are atomic, expire, and retain no account strings',
    );

    if (control) {
      await run(control, ['pause'], { timeout: 5000 });
      try {
        const denied = await post(0, 'password-recovery', email);
        assert.equal(denied.status, 503);
        assert.equal(
          (await denied.json()).message,
          'This operation is temporarily unavailable.',
        );
        await ready(1);
      } finally {
        await run(control, ['resume'], { timeout: 5000 });
      }
      const recovered = await post(1, 'email-verification/resend', email);
      assert.equal(recovered.status, 201);
      console.log(
        'PASS Redis interruption fails sensitive operations safely and preserves database readiness',
      );
    }
  } finally {
    first.onModuleDestroy();
    second.onModuleDestroy();
    client.disconnect();
    await Promise.all(
      servers.map(async (server) => {
        if (server.exitCode !== null) return;
        const exit = once(server, 'exit');
        server.kill('SIGTERM');
        await exit;
      }),
    );
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
