const assert = require('node:assert/strict');
const { authenticator } = require('otplib');

async function httpSignIn(base, origin, email, password) {
  const post = (path, body) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify(body),
    });
  let response = await post('/auth/login', { email, password });
  assert.equal(response.status, 201, 'Expected valid synthetic credentials');
  const login = await response.json();
  if (login.challenge) {
    assert.equal(response.headers.get('set-cookie'), null);
    assert.ok(login.setupKey, 'Synthetic administrator should be unenrolled');
    response = await post('/auth/mfa', {
      challenge: login.challenge,
      code: authenticator.generate(login.setupKey),
    });
    assert.equal(
      response.status,
      201,
      'Synthetic administrator MFA must complete',
    );
  }
  return response.headers.get('set-cookie').split(';')[0];
}
module.exports = { httpSignIn };
