const assert = require('node:assert/strict');
const { writeFileSync, renameSync } = require('node:fs');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const env = process.env;
const db = new URL(env.DATABASE_URL);
assert.equal(env.CMS_TEST_DATABASE, 'true');
assert.equal(env.NODE_ENV, 'test');
assert.equal(env.MPESA_ENVIRONMENT, 'disabled');
assert.equal(db.hostname, '127.0.0.1');
assert.match(db.pathname, /^\/cms_perf_[a-f0-9]{12}_test$/);
assert.equal(new URL(env.CMS_REDIS_URL).hostname, '127.0.0.1');
assert.equal(env.SMTP_HOST, '127.0.0.1');
const worker = process.argv[1]?.endsWith('/dist/worker.js');
if (worker) {
  // The worker can only receive synthetic responses. Never delegate to native fetch.
  global.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, 'https://sandbox.safaricom.co.ke');
    if (url.pathname.startsWith('/oauth/'))
      return Response.json({ access_token: 'synthetic', expires_in: '3599' });
    assert.equal(url.pathname, '/mpesa/stkpushquery/v1/query');
    const { CheckoutRequestID } = JSON.parse(init.body);
    assert.match(CheckoutRequestID, /^perf-/);
    return Response.json({
      ResponseCode: '0',
      ResultCode: '0',
      CheckoutRequestID,
    });
  };
  Object.assign(env, {
    MPESA_ENVIRONMENT: 'sandbox',
    MPESA_CONSULTATION_FEE_KES: '100',
    MPESA_CONSUMER_KEY: 'synthetic',
    MPESA_CONSUMER_SECRET: 'synthetic',
    MPESA_SHORTCODE: '174379',
    MPESA_PASSKEY: 'synthetic',
    MPESA_CALLBACK_URL: 'https://fixture.example.test/api/v1/mpesa/callback',
  });
}
// Probe only the test processes. Include scheduling and BEGIN in this upper bound.
const { PrismaService } = require('../../dist/prisma/prisma.service');
const transact = PrismaService.prototype.$transaction;
let checkoutAndBeginMaxMs = 0;
PrismaService.prototype.$transaction = function (callback, options) {
  if (typeof callback !== 'function')
    return transact.call(this, callback, options);
  const start = performance.now();
  return transact.call(
    this,
    (tx) => {
      checkoutAndBeginMaxMs = Math.max(
        checkoutAndBeginMaxMs,
        performance.now() - start,
      );
      return callback(tx);
    },
    options,
  );
};
const file = env.CMS_BENCH_DIR + '/' + (worker ? 'worker' : 'api') + '.json';
const loop = monitorEventLoopDelay({ resolution: 10 });
loop.enable();
let peakRss = 0;
setInterval(() => {
  const { user, system } = process.cpuUsage();
  peakRss = Math.max(peakRss, process.memoryUsage.rss());
  writeFileSync(
    file + '.tmp',
    JSON.stringify({
      at: Date.now(),
      checkoutAndBeginMaxMs,
      peakRss,
      cpuMs: (user + system) / 1000,
      loopP99Ms: loop.percentile(99) / 1e6,
    }),
  );
  renameSync(file + '.tmp', file);
}, 1000).unref();
