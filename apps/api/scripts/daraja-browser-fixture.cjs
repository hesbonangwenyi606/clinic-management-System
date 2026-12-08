const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');

assert.equal(process.env.CMS_TEST_DATABASE, 'true');
assert.equal(process.env.NODE_ENV, 'test');
const databaseUrl =
  process.env.DATABASE_URL ??
  readFileSync(process.env.DATABASE_URL_FILE, 'utf8').trim();
assert.match(new URL(databaseUrl).pathname, /_test$/);

const local = new URL(process.env.CMS_TEST_DARAJA_FIXTURE_URL);
assert.equal(local.protocol, 'http:');
const inContainer = process.env.CMS_TEST_DARAJA_CONTAINER === 'true';
assert.equal(
  local.hostname,
  inContainer && require.main !== module ? 'daraja-fixture' : '127.0.0.1',
);

if (require.main === module) {
  let prompt;
  let count = 0;
  const checkouts = new Set();
  const unavailableCheckouts = new Set();
  const server = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    const send = (result) => response.end(JSON.stringify(result));
    const checkoutId = () => 'ws_CO_browser_fixture_' + count;
    const path = new URL(request.url, local);
    if (process.env.CMS_TEST_DARAJA_TRACE === 'true')
      console.log(
        `synthetic-daraja-request ${request.method} ${path.pathname}`,
      );
    if (request.url.startsWith('/oauth/')) {
      send({ access_token: 'synthetic-browser-token', expires_in: '3599' });
    } else if (request.url === '/mpesa/stkpush/v1/processrequest') {
      const bytes = [];
      for await (const chunk of request) bytes.push(chunk);
      prompt = JSON.parse(Buffer.concat(bytes).toString());
      count++;
      checkouts.add(checkoutId());
      send({
        ResponseCode: '0',
        MerchantRequestID: 'synthetic-browser',
        CheckoutRequestID: checkoutId(),
      });
    } else if (request.url === '/mpesa/stkpushquery/v1/query') {
      const bytes = [];
      for await (const chunk of request) bytes.push(chunk);
      const query = JSON.parse(Buffer.concat(bytes).toString());
      if (unavailableCheckouts.has(query.CheckoutRequestID)) {
        response.statusCode = 503;
        send({});
        return;
      }
      if (!checkouts.has(query.CheckoutRequestID)) response.statusCode = 404;
      send({
        ResponseCode: '0',
        ResultCode: '0',
        CheckoutRequestID: query.CheckoutRequestID,
      });
    } else if (path.pathname === '/synthetic-callback' && prompt) {
      const lookup = path.searchParams.get('lookup');
      if (lookup === 'unavailable') unavailableCheckouts.add(checkoutId());
      if (lookup === 'available') unavailableCheckouts.delete(checkoutId());
      const token = new URL(prompt.CallBackURL).pathname.split('/').at(-1);
      send({
        token,
        body: {
          Body: {
            stkCallback: {
              CheckoutRequestID: checkoutId(),
              MerchantRequestID: 'synthetic-browser',
              ResultCode: 0,
              CallbackMetadata: {
                Item: [
                  { Name: 'Amount', Value: prompt.Amount },
                  {
                    Name: 'MpesaReceiptNumber',
                    Value:
                      count === 1
                        ? 'SYNBROWSER123'
                        : 'SYNBROWSER' + count + '123',
                  },
                  { Name: 'PhoneNumber', Value: Number(prompt.PhoneNumber) },
                ],
              },
            },
          },
        },
      });
    } else {
      response.statusCode = 404;
      send({});
    }
  });
  const listenAddress = inContainer ? '0.0.0.0' : local.hostname;
  server.listen(Number(local.port), listenAddress);
} else {
  const originalFetch = global.fetch;
  global.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== 'https://sandbox.safaricom.co.ke') {
      return originalFetch(input, init);
    }
    return originalFetch(new URL(url.pathname + url.search, local), init);
  };
}
