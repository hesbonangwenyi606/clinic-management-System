const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { authenticator } = require('otplib');
const { PrismaClient } = require('@prisma/client');
const { JwtService } = require('@nestjs/jwt');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { configureApp } = require('../dist/app.setup');
const {
  hashPassword,
  verifyPassword,
} = require('../dist/auth/password-policy');
const {
  AccountEmailService,
  tokenDigest,
} = require('../dist/auth/account-email.service');
const { readEmailWork } = require('../dist/auth/account-email-outbox');

const inbox = process.env.CMS_TEST_INBOX_URL;
const mailAddress = (prefix) => `${prefix}-${randomUUID()}@example.test`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let pumpEmail = async () => {};

async function mailLink(recipient, subject, previous, optional = false) {
  let count = optional ? 6 : 50;
  while (count--) {
    await pumpEmail();
    const response = await fetch(new URL('/api/v1/messages', inbox));
    assert.equal(response.status, 200, 'Mail capture inbox');
    const { messages } = await response.json();
    const found = messages.find(
      (message) =>
        message.Subject === subject &&
        message.To.some((to) => to.Address === recipient) &&
        message.ID !== previous,
    );
    if (found) {
      const detail = await fetch(
        new URL('/api/v1/message/' + found.ID, inbox),
      ).then((r) => r.json());
      const match = detail.Text.match(
        /https?:\/\/\S+#auth=(invitation|verify|reset)&token=[A-Za-z0-9_-]{43}/,
      );
      assert.ok(match, 'Email must carry the actual account link');
      const url = new URL(match[0]);
      assert.equal(url.origin, new URL(process.env.APP_PUBLIC_URL).origin);
      return {
        id: found.ID,
        url: url.href,
        token: new URLSearchParams(url.hash.slice(1)).get('token'),
      };
    }
    await pause(150);
  }
  if (!optional)
    assert.fail('Expected an actual captured authentication email');
}

test(
  'real PostgreSQL and captured SMTP authentication lifecycle',
  { skip: !inbox },
  async (t) => {
    assert.equal(process.env.CMS_TEST_DATABASE, 'true');
    assert.equal(process.env.SMTP_LOCAL_CAPTURE, 'true');
    assert.ok(
      ['localhost', '127.0.0.1', 'mailpit'].includes(new URL(inbox).hostname),
    );
    const database = decodeURIComponent(
      new URL(process.env.DATABASE_URL).pathname.slice(1),
    );
    assert.match(database, /_test$/);
    process.env.JWT_SECRET ??= randomBytes(48).toString('hex');
    process.env.CMS_MFA_KEY ??= randomBytes(32).toString('hex');
    const previousJobs = process.env.CMS_BACKGROUND_JOBS;
    const previousKey = process.env.CMS_AUTH_EMAIL_OUTBOX_KEY;
    process.env.CMS_BACKGROUND_JOBS = 'true';
    process.env.CMS_AUTH_EMAIL_OUTBOX_KEY ??= randomBytes(32).toString('hex');
    const origin = process.env.CMS_WEB_ORIGIN ?? 'http://localhost:3000';
    const db = new PrismaClient();
    const users = [];
    const patients = [];
    const sample = 'Synthetic passphrase green meadow';
    const replacement = 'New synthetic passphrase for recovery';
    const invitationSubject = 'Activate your Clinic CMS account';
    const resetSubject = 'Reset your Clinic CMS password';
    const verifySubject = 'Verify your Clinic CMS email address';
    let app;
    try {
      assert.equal(
        (await db.$queryRaw`SELECT current_database() AS name`)[0].name,
        database,
      );
      app = configureApp(
        await NestFactory.create(AppModule, { logger: false }),
      );
      await app.listen(
        Number(process.env.CMS_TEST_AUTH_PORT ?? 0),
        '127.0.0.1',
      );
      const emailWorker = app.get(AccountEmailService);
      pumpEmail = () => emailWorker.processPending();
      const base = (await app.getUrl()) + '/api/v1';
      async function request(
        path,
        status,
        { method = 'POST', body, cookie, requestOrigin = origin } = {},
      ) {
        const response = await fetch(base + path, {
          method,
          headers: {
            ...(requestOrigin ? { Origin: requestOrigin } : {}),
            ...(cookie ? { cookie } : {}),
            ...(body ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        if (status !== undefined)
          assert.equal(response.status, status, method + ' ' + path);
        return {
          status: response.status,
          body: await response.json(),
          cookie: response.headers.get('set-cookie')?.split(';')[0],
          correlationId: response.headers.get('x-request-id'),
        };
      }
      async function fixture(role) {
        const user = await db.user.create({
          data: {
            email: mailAddress('fixture'),
            firstName: 'Synthetic',
            lastName: 'Fixture',
            role,
            passwordHash: await hashPassword(sample),
          },
        });
        users.push(user.id);
        return user;
      }
      const auth = (email, password = sample) => ({
        body: { email, password },
      });
      const signIn = async (email, password = sample) => {
        const result = await request('/auth/login', 201, auth(email, password));
        assert.ok(result.cookie);
        return result.cookie;
      };
      const tokenBody = (token, password = sample) => ({
        body: { token, password, confirmation: password },
      });
      await t.test(
        'audit uses verified account identity and omits profile and credential content',
        async () => {
          const staff = await fixture('RECEPTIONIST');
          const outsider = await fixture('RECEPTIONIST');
          const cookie = await signIn(staff.email);
          const profilePhoto = 'data:image/jpeg;base64,/9j/2Q==';
          await request('/auth/profile', 400, {
            method: 'PATCH',
            body: { profilePhoto, userId: outsider.id },
            cookie,
          });
          const profile = await request('/auth/profile', 200, {
            method: 'PATCH',
            body: { profilePhoto },
            cookie,
          });
          const events = await db.auditLog.findMany({
            where: { entityId: staff.id },
          });
          assert.deepEqual(events.map((event) => event.action).sort(), [
            'AUTH_LOGIN',
            'AUTH_PROFILE_UPDATED',
          ]);
          assert.ok(
            events.every(
              (event) =>
                event.userId === staff.id &&
                event.actorType === 'EMPLOYEE' &&
                event.outcome === 'SUCCESS',
            ),
          );
          const savedProfile = events.find(
            (event) => event.action === 'AUTH_PROFILE_UPDATED',
          );
          assert.ok(profile.correlationId);
          assert.equal(savedProfile.correlationId, profile.correlationId);
          const serialized = JSON.stringify(events);
          for (const prohibited of [
            profilePhoto,
            staff.passwordHash,
            sample,
            cookie,
            staff.email,
          ]) {
            assert.ok(
              !serialized.includes(prohibited),
              'Prohibited account data reached audit.',
            );
          }
        },
      );
      await t.test(
        'active sessions renew within the absolute cap and respect revocation and MFA',
        async () => {
          const jwt = new JwtService({ secret: process.env.JWT_SECRET });
          const staff = await fixture('RECEPTIONIST');
          const original = await signIn(staff.email);
          const claims = jwt.decode(original.split('=')[1]);
          assert.ok(claims.startedAt);
          const now = Math.floor(Date.now() / 1000);
          const dated = (startedAt, exp = now + 60) =>
            'cms_session=' +
            jwt.sign({ ...claims, startedAt, iat: now - 16 * 60, exp });
          const active = dated(now - 16 * 60);
          const me = { method: 'GET', cookie: active };
          const foreign = await request('/auth/me', 200, {
            ...me,
            requestOrigin: 'https://untrusted.example.test',
          });
          assert.equal(foreign.cookie, undefined);
          const attempt = await db.mpesaAttempt.create({
            data: {
              createdById: staff.id,
              phone: '0700000000',
              amount: 1,
              tokenHash: randomUUID(),
              status: 'PENDING',
            },
          });
          try {
            const paymentStatus = await request(
              '/mpesa/consultation/' + attempt.id,
              200,
              me,
            );
            assert.equal(paymentStatus.cookie, undefined);
          } finally {
            await db.mpesaAttempt.delete({ where: { id: attempt.id } });
          }
          const renewed = await request('/auth/me', 200, me);
          assert.ok(renewed.cookie && renewed.cookie !== active);
          const updated = jwt.decode(renewed.cookie.split('=')[1]);
          assert.equal(updated.startedAt, now - 16 * 60);
          assert.ok(updated.exp > now + 60);
          const nearLimit = await request('/auth/me', 200, {
            ...me,
            cookie: dated(now - 8 * 3600 + 30),
          });
          assert.equal(
            jwt.decode(nearLimit.cookie.split('=')[1]).exp,
            now + 30,
          );
          await request('/auth/me', 401, {
            ...me,
            cookie: dated(now - 8 * 3600),
          });
          await request('/auth/me', 401, {
            ...me,
            cookie: dated(now - 16 * 60, now - 1),
          });
          await db.user.update({
            where: { id: staff.id },
            data: { additionalRoles: ['CLINIC_ADMIN'] },
          });
          await request('/auth/me', 401, me);
          await db.user.update({
            where: { id: staff.id },
            data: { additionalRoles: [], active: false },
          });
          await request('/auth/me', 401, me);
          await db.user.update({
            where: { id: staff.id },
            data: { active: true },
          });
          await request('/auth/logout', 201, { cookie: renewed.cookie });
          await request('/auth/me', 401, me);
          await request('/auth/me', 401, { ...me, cookie: renewed.cookie });
        },
      );
      const administrator = await fixture('SUPER_ADMIN');
      let adminCookie;
      let recoveryCodes;
      let setupKey;
      await t.test(
        'mandatory MFA enrollment, challenged sign-in and replay protection',
        async () => {
          const begun = await request(
            '/auth/login',
            201,
            auth(administrator.email),
          );
          assert.equal(begun.cookie, undefined);
          setupKey = begun.body.setupKey;
          assert.ok(setupKey);
          await request('/operations/dashboard', 401, { method: 'GET' });
          const challengeBody = (code) => ({
            body: { challenge: begun.body.challenge, code },
          });
          await request('/auth/mfa', 401, challengeBody('00000a'));
          const enrolled = await request(
            '/auth/mfa',
            201,
            challengeBody(
              authenticator
                .clone({ epoch: Date.now() - 30000 })
                .generate(setupKey),
            ),
          );
          adminCookie = enrolled.cookie;
          const jwt = new JwtService({ secret: process.env.JWT_SECRET });
          const claims = jwt.decode(adminCookie.split('=')[1]);
          const renewalTime = Math.floor(Date.now() / 1000);
          const older =
            'cms_session=' +
            jwt.sign({
              ...claims,
              startedAt: renewalTime - 16 * 60,
              iat: renewalTime - 16 * 60,
              exp: renewalTime + 60,
            });
          const trustedRead = { method: 'GET', cookie: older };
          const alerts = await request(
            '/patients/reception-alerts',
            200,
            trustedRead,
          );
          assert.equal(alerts.cookie, undefined);
          const activeRead = await request('/auth/me', 200, trustedRead);
          assert.ok(activeRead.cookie && activeRead.cookie !== older);

          recoveryCodes = enrolled.body.recoveryCodes;
          assert.equal(recoveryCodes.length, 10);
          const saved = await db.user.findUniqueOrThrow({
            where: { id: administrator.id },
          });
          assert.notEqual(saved.mfaSecret, setupKey);
          assert.ok(saved.mfaEnrolledAt);
          assert.equal(
            saved.mfaRecoveryHashes.includes(recoveryCodes[0]),
            false,
          );
          await request(
            '/auth/mfa',
            401,
            challengeBody(authenticator.generate(setupKey)),
          );
          const second = await request(
            '/auth/login',
            201,
            auth(administrator.email),
          );
          assert.equal(second.body.setupKey, undefined);
          assert.equal(second.cookie, undefined);
          const now = Date.now();
          const codeAt = (step) =>
            authenticator
              .clone({ epoch: now + step * 30_000 })
              .generate(setupKey);
          const currentWindow = new Set([-1, 0, 1].map(codeAt));
          const expiredCode = [-6, -7, -8]
            .map(codeAt)
            .find((value) => !currentWindow.has(value));
          assert.ok(expiredCode);
          await request('/auth/mfa', 401, {
            body: { challenge: second.body.challenge, code: expiredCode },
          });
          const code = authenticator.generate(setupKey);
          await request('/auth/mfa', 201, {
            body: { challenge: second.body.challenge, code },
          });
          const third = await request(
            '/auth/login',
            201,
            auth(administrator.email),
          );
          await request('/auth/mfa', 401, {
            body: { challenge: third.body.challenge, code },
          });
          const recovered = await request('/auth/mfa', 201, {
            body: { challenge: third.body.challenge, code: recoveryCodes[0] },
          });
          adminCookie = recovered.cookie;
          const fourth = await request(
            '/auth/login',
            201,
            auth(administrator.email),
          );
          await request('/auth/mfa', 401, {
            body: { challenge: fourth.body.challenge, code: recoveryCodes[0] },
          });
          await request('/operations/dashboard', 200, {
            method: 'GET',
            cookie: adminCookie,
          });
        },
      );
      const employeeEmail = mailAddress('employee');
      let employeeCookie;
      let employeeId;
      await t.test(
        'employee invitation delivery, resend, concurrent activation, and cookie protection',
        async () => {
          const body = {
            email: employeeEmail,
            firstName: 'Synthetic',
            lastName: 'Employee',
            role: 'RECEPTIONIST',
          };
          const employee = await request('/operations/staff', 201, {
            cookie: adminCookie,
            body,
          });
          users.push(employee.body.id);
          employeeId = employee.body.id;
          assert.equal(
            employee.body.queued,
            true,
            JSON.stringify({
              backgroundJobsEnabled: process.env.CMS_BACKGROUND_JOBS === 'true',
              smtpHostConfigured: Boolean(process.env.SMTP_HOST),
              smtpFromConfigured: Boolean(process.env.SMTP_FROM),
              localCaptureEnabled: process.env.SMTP_LOCAL_CAPTURE === 'true',
            }),
          );
          assert.equal(employee.body.delivered, undefined);
          const pending = await db.authEmailOutbox.findFirstOrThrow({
            where: { userId: employeeId, kind: 'LINK' },
          });
          assert.equal(pending.attempts, 0);
          assert.ok(pending.sealed && !pending.sealed.includes(employeeEmail));
          assert.equal(pending.correlationId, employee.correlationId);
          assert.equal(employee.body.password, undefined);
          const first = await mailLink(employeeEmail, invitationSubject);
          await db.authEmailToken.update({
            where: { digest: tokenDigest(first.token) },
            data: { expiresAt: new Date(0) },
          });
          await request(
            '/auth/invitation/activate',
            400,
            tokenBody(first.token),
          );
          await request('/auth/login', 401, auth(employeeEmail));
          await request('/auth/invitation/resend', 201, {
            body: { email: employeeEmail },
          });
          const second = await mailLink(
            employeeEmail,
            invitationSubject,
            first.id,
          );
          await request(
            '/auth/invitation/activate',
            400,
            tokenBody(first.token),
          );
          await request(
            '/auth/password-recovery/reset',
            400,
            tokenBody(second.token),
          );
          const results = await Promise.all([
            request(
              '/auth/invitation/activate',
              undefined,
              tokenBody(second.token),
            ),
            request(
              '/auth/invitation/activate',
              undefined,
              tokenBody(second.token),
            ),
          ]);
          assert.deepEqual(
            results.map((result) => result.status).sort(),
            [201, 400],
          );
          employeeCookie = await signIn(employeeEmail);
          await request('/operations/dashboard', 200, {
            method: 'GET',
            cookie: employeeCookie,
          });
          const patientBody = { firstName: 'Synthetic', lastName: 'Patient' };
          await request('/patients', 403, {
            cookie: employeeCookie,
            requestOrigin: null,
            body: patientBody,
          });
          await request('/patients', 403, {
            cookie: employeeCookie,
            requestOrigin: 'https://untrusted.example.test',
            body: patientBody,
          });
          for (const route of ['/auth/login', '/AUTH/LOGIN']) {
            await request(route, 403, {
              ...auth(employeeEmail),
              requestOrigin: null,
            });
          }
        },
      );
      await t.test(
        'correcting an unactivated account replaces its invitation',
        async () => {
          const incorrectEmail = mailAddress('incorrect');
          const correctEmail = mailAddress('corrected');
          const created = await request('/operations/staff', 201, {
            cookie: adminCookie,
            body: {
              email: incorrectEmail,
              firstName: 'Synthetic',
              lastName: 'Correction',
              role: 'RECEPTIONIST',
            },
          });
          users.push(created.body.id);
          const obsolete = await mailLink(incorrectEmail, invitationSubject);
          const updated = await request(
            '/operations/staff/' + created.body.id,
            200,
            {
              cookie: adminCookie,
              method: 'PATCH',
              body: {
                email: correctEmail,
                firstName: 'Synthetic',
                lastName: 'Correction',
              },
            },
          );
          assert.equal(updated.body.email, correctEmail);
          assert.equal(updated.body.queued, true);
          assert.equal(updated.body.delivered, undefined);
          await request(
            '/auth/invitation/activate',
            400,
            tokenBody(obsolete.token),
          );
          const issued = await mailLink(correctEmail, invitationSubject);
          await request(
            '/auth/invitation/activate',
            201,
            tokenBody(issued.token),
          );
          await signIn(correctEmail);
        },
      );
      await t.test(
        'patient receives an invitation and server ownership remains isolated',
        async () => {
          const own = await request('/patients', 201, {
            cookie: adminCookie,
            body: { firstName: 'Synthetic', lastName: 'Own' },
          });
          const other = await request('/patients', 201, {
            cookie: adminCookie,
            body: { firstName: 'Synthetic', lastName: 'Other' },
          });
          patients.push(own.body.id, other.body.id);
          const email = mailAddress('patient');
          const patient = await request('/operations/staff', 201, {
            cookie: adminCookie,
            body: {
              email,
              firstName: 'Synthetic',
              lastName: 'Patient',
              role: 'PATIENT',
              patientId: own.body.id,
            },
          });
          users.push(patient.body.id);
          const invitation = await mailLink(email, invitationSubject);
          await request(
            '/auth/invitation/activate',
            201,
            tokenBody(invitation.token),
          );
          const patientCookie = await signIn(email);
          const portal = await request('/operations/portal', 200, {
            method: 'GET',
            cookie: patientCookie,
          });
          assert.equal(portal.body.patientNumber, own.body.patientNumber);
          await request('/patients/' + other.body.id, 403, {
            method: 'GET',
            cookie: patientCookie,
          });
        },
      );
      await t.test(
        'verified address change, password reset, and session revocation',
        async () => {
          const newEmail = mailAddress('new-email');
          const pending = await request(
            '/operations/staff/' + employeeId,
            200,
            {
              method: 'PATCH',
              cookie: adminCookie,
              body: {
                email: newEmail,
                firstName: 'Synthetic',
                lastName: 'Employee',
              },
            },
          );
          assert.equal(pending.body.email, employeeEmail);
          const expiredProof = await mailLink(newEmail, verifySubject);
          await db.authEmailToken.update({
            where: { digest: tokenDigest(expiredProof.token) },
            data: { expiresAt: new Date(0) },
          });
          await request('/auth/email-verification', 400, {
            body: { token: expiredProof.token },
          });
          await request('/auth/email-verification/resend', 201, {
            body: { email: newEmail },
          });
          const proof = await mailLink(
            newEmail,
            verifySubject,
            expiredProof.id,
          );
          await request('/auth/email-verification', 201, {
            body: { token: proof.token },
          });
          await request('/auth/email-verification', 400, {
            body: { token: proof.token },
          });
          await request('/auth/me', 401, {
            method: 'GET',
            cookie: employeeCookie,
          });
          employeeCookie = await signIn(newEmail);
          const unknown = await request('/auth/password-recovery', 201, {
            body: { email: mailAddress('unknown') },
          });
          const accepted = await request('/auth/password-recovery', 201, {
            body: { email: newEmail },
          });
          assert.deepEqual(accepted.body, unknown.body);
          const expired = await mailLink(newEmail, resetSubject);
          await db.authEmailToken.update({
            where: { digest: tokenDigest(expired.token) },
            data: { expiresAt: new Date(0) },
          });
          await request(
            '/auth/password-recovery/reset',
            400,
            tokenBody(expired.token, replacement),
          );
          await request('/auth/password-recovery', 201, {
            body: { email: newEmail },
          });
          const reset = await mailLink(newEmail, resetSubject, expired.id);
          const linkEvents = await db.auditLog.findMany({
            where: { entityId: employeeId, action: 'AUTH_RESET_LINK_ISSUED' },
          });
          assert.equal(linkEvents.length, 2);
          assert.ok(
            linkEvents.every(
              (event) => event.userId === null && event.actorType === 'SYSTEM',
            ),
          );
          const serializedLinks = JSON.stringify(linkEvents);
          for (const prohibited of [
            newEmail,
            reset.token,
            expired.token,
            tokenDigest(reset.token),
          ]) {
            assert.ok(
              !serializedLinks.includes(prohibited),
              'Prohibited link data reached audit.',
            );
          }
          const competingResets = await Promise.all(
            Array.from({ length: 2 }, () =>
              request(
                '/auth/password-recovery/reset',
                undefined,
                tokenBody(reset.token, replacement),
              ),
            ),
          );
          assert.deepEqual(
            competingResets.map((result) => result.status).sort(),
            [201, 400],
          );
          await request(
            '/auth/password-recovery/reset',
            400,
            tokenBody(reset.token, replacement),
          );
          await request('/auth/me', 401, {
            method: 'GET',
            cookie: employeeCookie,
          });
          await request('/auth/login', 401, auth(newEmail));
          employeeCookie = await signIn(newEmail, replacement);
          await request('/auth/password', 201, {
            cookie: employeeCookie,
            body: { currentPassword: replacement, password: sample },
          });
          await request('/auth/me', 401, {
            method: 'GET',
            cookie: employeeCookie,
          });
          assert.equal(
            await verifyPassword(
              sample,
              (await db.user.findUniqueOrThrow({ where: { id: employeeId } }))
                .passwordHash,
            ),
            true,
          );
          employeeCookie = await signIn(newEmail);
          await request('/auth/logout', 201, { cookie: employeeCookie });
          await request('/auth/me', 401, {
            method: 'GET',
            cookie: employeeCookie,
          });
        },
      );
      await t.test(
        'unavailable SMTP gives generic acceptance and a later resend works',
        async () => {
          const user = await fixture('RECEPTIONIST');
          const smtpPort = process.env.SMTP_PORT;
          try {
            process.env.SMTP_PORT = '1';
            await request('/auth/email-verification/resend', 201, {
              body: { email: user.email },
            });
            assert.equal(
              await mailLink(user.email, verifySubject, undefined, true),
              undefined,
            );
          } finally {
            process.env.SMTP_PORT = smtpPort;
          }
          await request('/auth/email-verification/resend', 201, {
            body: { email: user.email },
          });
          assert.ok(await mailLink(user.email, verifySubject));
        },
      );
      await t.test(
        'committed work survives an abandoned claim and concurrent workers submit once',
        async () => {
          const email = mailAddress('abandoned-worker');
          const employee = await request('/operations/staff', 201, {
            cookie: adminCookie,
            body: {
              email,
              firstName: 'Synthetic',
              lastName: 'Abandoned',
              role: 'RECEPTIONIST',
            },
          });
          const userId = employee.body.id;
          users.push(userId);
          const work = await db.authEmailOutbox.findFirstOrThrow({
            where: { userId, kind: 'LINK' },
          });
          const { token } = readEmailWork(work.id, work.sealed);
          const saved = await db.authEmailToken.findUniqueOrThrow({
            where: { userId_purpose: { userId, purpose: 'INVITATION' } },
          });
          assert.equal(saved.digest, tokenDigest(token));
          assert.ok(!JSON.stringify(work).includes(token));
          await db.authEmailOutbox.update({
            where: { id: work.id },
            data: {
              claimId: randomUUID(),
              attempts: 1,
              availableAt: new Date(Date.now() + 60_000),
            },
          });
          await pumpEmail();
          let current = await db.authEmailOutbox.findUniqueOrThrow({
            where: { id: work.id },
          });
          assert.equal(current.attempts, 1);
          assert.equal(current.finishedAt, null);
          await db.authEmailOutbox.update({
            where: { id: work.id },
            data: { availableAt: new Date(0) },
          });
          await Promise.all([pumpEmail(), pumpEmail()]);
          const invitation = await mailLink(email, invitationSubject);
          assert.equal(invitation.token, token);
          current = await db.authEmailOutbox.findUniqueOrThrow({
            where: { id: work.id },
          });
          assert.equal(current.attempts, 2);
          assert.ok(current.finishedAt);
          assert.equal(current.sealed, null);
          assert.equal(current.claimId, null);
          assert.equal(
            await mailLink(email, invitationSubject, invitation.id, true),
            undefined,
          );
          await request(
            '/auth/invitation/activate',
            201,
            tokenBody(invitation.token),
          );
        },
      );
      await t.test(
        'a worker missing SMTP configuration leaves an accepted request retryable',
        async () => {
          const user = await fixture('RECEPTIONIST');
          await request('/auth/email-verification/resend', 201, {
            body: { email: user.email },
          });
          const requests = await db.authEmailOutbox.findMany({
            where: { kind: 'REQUEST', purpose: 'VERIFY', finishedAt: null },
          });
          const work = requests.find(
            (row) => readEmailWork(row.id, row.sealed).email === user.email,
          );
          assert.ok(work);
          const smtpHost = process.env.SMTP_HOST;
          try {
            delete process.env.SMTP_HOST;
            await pumpEmail();
          } finally {
            process.env.SMTP_HOST = smtpHost;
          }
          const retry = await db.authEmailOutbox.findUniqueOrThrow({
            where: { id: work.id },
          });
          assert.equal(retry.finishedAt, null);
          assert.equal(retry.attempts, 1);
          assert.ok(retry.sealed);
          await db.authEmailOutbox.update({
            where: { id: work.id },
            data: { availableAt: new Date(0) },
          });
          const verification = await mailLink(user.email, verifySubject);
          await request('/auth/email-verification', 201, {
            body: { token: verification.token },
          });
        },
      );
      await t.test(
        'SMTP retry recovers without a new request and stale link work is discarded',
        async () => {
          const user = await fixture('RECEPTIONIST');
          const smtpPort = process.env.SMTP_PORT;
          let work;
          try {
            process.env.SMTP_PORT = '1';
            await request('/auth/email-verification/resend', 201, {
              body: { email: user.email },
            });
            await pumpEmail();
            await pumpEmail();
            work = await db.authEmailOutbox.findFirstOrThrow({
              where: { userId: user.id, kind: 'LINK', finishedAt: null },
            });
            assert.equal(work.attempts, 1);
            assert.ok(work.availableAt > new Date());
            assert.ok(work.sealed);
          } finally {
            process.env.SMTP_PORT = smtpPort;
          }
          await db.authEmailOutbox.update({
            where: { id: work.id },
            data: { availableAt: new Date(0) },
          });
          const verification = await mailLink(user.email, verifySubject);
          assert.equal(
            verification.token,
            readEmailWork(work.id, work.sealed).token,
          );
          const delivered = await db.authEmailOutbox.findUniqueOrThrow({
            where: { id: work.id },
          });
          assert.equal(delivered.attempts, 2);
          assert.equal(delivered.sealed, null);

          await request('/auth/email-verification/resend', 201, {
            body: { email: user.email },
          });
          await pumpEmail();
          const stale = await db.authEmailOutbox.findFirstOrThrow({
            where: { userId: user.id, kind: 'LINK', finishedAt: null },
          });
          await db.authEmailOutbox.update({
            where: { id: stale.id },
            data: { availableAt: new Date(Date.now() + 60_000) },
          });
          await request('/auth/email-verification/resend', 201, {
            body: { email: user.email },
          });
          await pumpEmail();
          await db.authEmailOutbox.update({
            where: { id: stale.id },
            data: { availableAt: new Date(0) },
          });
          const latest = await mailLink(
            user.email,
            verifySubject,
            verification.id,
          );
          assert.notEqual(
            latest.token,
            readEmailWork(stale.id, stale.sealed).token,
          );
          await request('/auth/email-verification', 201, {
            body: { token: latest.token },
          });
          const discarded = await db.authEmailOutbox.findUniqueOrThrow({
            where: { id: stale.id },
          });
          assert.equal(discarded.sealed, null);
          assert.ok(discarded.finishedAt);
          const { messages } = await fetch(
            new URL('/api/v1/messages', inbox),
          ).then((r) => r.json());
          const incoming = messages.filter(
            (message) =>
              message.Subject === verifySubject &&
              message.To.some((to) => to.Address === user.email),
          );
          assert.equal(incoming.length, 2);
        },
      );
      await t.test(
        'permanent SMTP failure clears payload and expired work does not leave the database',
        async () => {
          const failedUser = await fixture('RECEPTIONIST');
          const staleUser = await fixture('RECEPTIONIST');
          const smtpPort = process.env.SMTP_PORT;
          try {
            process.env.SMTP_PORT = '1';
            for (const user of [failedUser, staleUser]) {
              await request('/auth/email-verification/resend', 201, {
                body: { email: user.email },
              });
            }
            await pumpEmail();
            const failed = await db.authEmailOutbox.findFirstOrThrow({
              where: { userId: failedUser.id, kind: 'LINK' },
            });
            const stale = await db.authEmailOutbox.findFirstOrThrow({
              where: { userId: staleUser.id, kind: 'LINK' },
            });
            await db.authEmailOutbox.update({
              where: { id: failed.id },
              data: { attempts: 5 },
            });
            await db.authEmailOutbox.update({
              where: { id: stale.id },
              data: { expiresAt: new Date(0) },
            });
            await pumpEmail();
            const exhausted = await db.authEmailOutbox.findUniqueOrThrow({
              where: { id: failed.id },
            });
            assert.equal(exhausted.attempts, 6);
            assert.equal(exhausted.failed, true);
            assert.ok(exhausted.finishedAt);
            assert.equal(exhausted.sealed, null);
            assert.equal(
              await db.authEmailOutbox.count({ where: { id: stale.id } }),
              0,
            );
          } finally {
            process.env.SMTP_PORT = smtpPort;
          }
          assert.equal(
            await mailLink(failedUser.email, verifySubject, undefined, true),
            undefined,
          );
          assert.equal(
            await mailLink(staleUser.email, verifySubject, undefined, true),
            undefined,
          );
        },
      );
      await t.test('per-account mail requests are rate-limited', async () => {
        const email = mailAddress('unregistered');
        for (let attempt = 0; attempt < 3; attempt++) {
          await request('/auth/password-recovery', 201, { body: { email } });
        }
        await request('/auth/password-recovery', 429, {
          body: { email: email.toUpperCase() },
        });
        await request('/auth/password-recovery', 201, {
          body: { email: mailAddress('another-account') },
        });
      });
      await t.test(
        'authorized MFA reset revokes the current session',
        async () => {
          await request('/auth/mfa/reset', 201, {
            cookie: adminCookie,
            body: { password: sample, recoveryCode: recoveryCodes[1] },
          });
          await request('/auth/me', 401, {
            method: 'GET',
            cookie: adminCookie,
          });
          const pending = await request(
            '/auth/login',
            201,
            auth(administrator.email),
          );
          assert.ok(pending.body.setupKey);
          assert.equal(pending.cookie, undefined);
        },
      );
    } finally {
      pumpEmail = async () => {};
      if (app) await app.close();
      if (previousJobs === undefined) delete process.env.CMS_BACKGROUND_JOBS;
      else process.env.CMS_BACKGROUND_JOBS = previousJobs;
      if (previousKey === undefined)
        delete process.env.CMS_AUTH_EMAIL_OUTBOX_KEY;
      else process.env.CMS_AUTH_EMAIL_OUTBOX_KEY = previousKey;
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { userId: { in: users } },
            { entityType: 'User', entityId: { in: users } },
          ],
        },
      });
      await db.user.deleteMany({ where: { id: { in: users } } });
      await db.patient.deleteMany({ where: { id: { in: patients } } });
      await db.$disconnect();
    }
  },
);
