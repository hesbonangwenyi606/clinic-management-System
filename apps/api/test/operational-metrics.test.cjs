const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
  metricsAuthorized,
  observeRequest,
  renderMetrics,
} = require('../dist/health/operational-metrics');

test('metrics authorization rejects absent, malformed and incorrect tokens', () => {
  process.env.CMS_METRICS_TOKEN = 'synthetic-metrics-token-for-tests';
  assert.equal(metricsAuthorized(undefined), false);
  assert.equal(
    metricsAuthorized('Basic synthetic-metrics-token-for-tests'),
    false,
  );
  assert.equal(metricsAuthorized('Bearer wrong-token'), false);
  assert.equal(
    metricsAuthorized('Bearer synthetic-metrics-token-for-tests'),
    true,
  );
});

test('HTTP metrics use a route template and never retain path parameters', () => {
  const response = new EventEmitter();
  response.statusCode = 503;
  const request = {
    method: 'GET',
    route: { path: '/api/v1/patients/:patientId' },
    params: { patientId: 'synthetic-patient-secret' },
    originalUrl: '/api/v1/patients/synthetic-patient-secret',
  };
  observeRequest(request, response);
  response.emit('finish');
  const output = renderMetrics();
  assert.match(output, /route="\/api\/v1\/patients\/\:patientId"/);
  assert.match(output, /status_class="5xx"/);
  assert.doesNotMatch(output, /synthetic-patient-secret/);
  assert.doesNotMatch(output, /originalUrl|params/);
});

test('production logger excludes error details and preserves service metadata', () => {
  const { OperationalLogger } = require('../dist/health/operational-logger');
  const logger = new OperationalLogger('worker');
  const marker = 'SYNTHETIC_POSTGRES_URL_TOKEN_CLINICAL_NOTE';
  const context = {
    context: 'ExceptionHandler',
    logLevel: 'error',
    errorStack: marker,
  };
  const event = logger.getJsonLogObject(new Error(marker), context);
  assert.equal(event.service, 'worker');
  assert.equal(event.environment, 'production');
  assert.equal(event.level, 'error');
  assert.equal(event.message.category, 'unexpected-error');
  assert.doesNotMatch(JSON.stringify(event), new RegExp(marker));
});

test('readiness shares a bounded single flight and recovers when the database responds', async () => {
  const { HealthController } = require('../dist/health.controller');
  let queries = 0;
  let complete;
  const pending = new Promise((resolve) => {
    complete = resolve;
  });
  const health = new HealthController({
    $queryRaw() {
      queries++;
      return pending;
    },
  });

  const first = health.ready();
  const second = health.ready();
  complete();
  assert.deepEqual(await Promise.all([first, second]), [
    { status: 'ready' },
    { status: 'ready' },
  ]);
  assert.equal(queries, 1);
  assert.deepEqual(await health.ready(), { status: 'ready' });
  assert.equal(queries, 2);
});

test('readiness times out without leaking dependency errors or piling up queries', async (t) => {
  const { HealthController } = require('../dist/health.controller');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let queries = 0;
  let rejectProbe;
  const pending = new Promise((_, reject) => {
    rejectProbe = reject;
  });
  const health = new HealthController({
    $queryRaw() {
      if (++queries === 1) return pending;
      return Promise.resolve();
    },
  });

  const first = health.ready();
  t.mock.timers.tick(2500);
  await assert.rejects(first, {
    status: 503,
    message: 'Database is unavailable.',
  });
  await assert.rejects(health.ready(), { status: 503 });
  assert.equal(queries, 1);
  rejectProbe(new Error('SYNTHETIC_DSN'));
  await Promise.resolve();
  assert.deepEqual(await health.ready(), { status: 'ready' });
  assert.deepEqual(health.live(), { status: 'ok' });
  assert.equal(queries, 2);
});
