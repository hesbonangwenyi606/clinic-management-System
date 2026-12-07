import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, ApiError } from '../src/lib/api.ts';

test('JSON requests send clinic credentials and are never cached', async (t) => {
  const body = JSON.stringify({ status: 'REQUESTED' });
  const signal = new AbortController().signal;
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ id: 'synthetic-result' }),
  );
  assert.deepEqual(
    await api('/operations/labs', { method: 'POST', body, signal }),
    {
      id: 'synthetic-result',
    },
  );
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(new URL(url).pathname, '/api/v1/operations/labs');
  assert.equal(init.credentials, 'include');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.signal, signal);
  assert.equal(init.headers.get('Content-Type'), 'application/json');
});

test('empty responses and validation errors preserve contract', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 204 }),
  );
  assert.equal(await api('/auth/logout'), undefined);
  fetch.mock.mockImplementation(async () =>
    Response.json(
      { message: ['First field is required', 'Second field is invalid'] },
      { status: 400 },
    ),
  );
  await assert.rejects(api('/patients'), {
    status: 400,
    message: 'First field is required, Second field is invalid',
  });
});

test('the production browser can address the API through its own origin', async (t) => {
  const previous = process.env.NEXT_PUBLIC_API_URL;
  process.env.NEXT_PUBLIC_API_URL = '/';
  try {
    const { api: sameOriginApi } =
      await import('../src/lib/api.ts?same-origin');
    const fetch = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ status: 'ready' }),
    );
    await sameOriginApi('/health/ready');
    assert.equal(fetch.mock.calls[0].arguments[0], '/api/v1/health/ready');
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = previous;
  }
});

test('aborted requests remain aborts and transport failures are actionable', async (t) => {
  const controller = new AbortController();
  controller.abort();
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw controller.signal.reason;
  });
  await assert.rejects(api('/patients', { signal: controller.signal }), {
    name: 'AbortError',
  });
  fetch.mock.mockImplementation(async () => {
    throw new TypeError('network failed');
  });
  await assert.rejects(
    api('/patients'),
    (error) => error instanceof ApiError && error.status === 0,
  );
});

test('a late successful response cannot cross an account change', async (t) => {
  const { advanceSessionGeneration } = await import('../src/lib/api.ts');
  let resolveResponse;
  t.mock.method(
    globalThis,
    'fetch',
    () =>
      new Promise((resolve) => {
        resolveResponse = resolve;
      }),
  );
  const pending = api('/operations/portal');
  advanceSessionGeneration();
  resolveResponse(Response.json({ patientNumber: 'SYNTHETIC' }));
  await assert.rejects(pending, { name: 'AbortError' });
});
