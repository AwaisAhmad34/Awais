import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { once } from 'node:events';
import {
  __resetAuthSecurityStateForTests,
  buildClearSessionCookie,
  buildSessionCookie,
  checkLoginLockout,
  recordLoginFailure,
  recordLoginSuccess,
  revokeSessionJti,
  signAppSessionToken,
  timingSafeEqualString,
  validateStrongPassword,
  verifyAppSessionToken,
  verifyCsrfRequest,
} from '../src/server/authSecurity';
import { authRouter } from '../src/server/authRoutes';
import { generateDynamicPassword, authenticateDynamicCampusLogin } from '../src/services/campusAuthSync';

test('strong password policy enforces length and character classes', () => {
  assert.equal(validateStrongPassword('123').ok, false);
  assert.equal(validateStrongPassword('Short1!A').ok, false);
  assert.equal(validateStrongPassword('alllowercase1234').ok, false);
  assert.equal(validateStrongPassword('ALLUPPERCASE1234').ok, false);
  assert.equal(validateStrongPassword('NoDigitsHereAtAll').ok, false);
  assert.equal(validateStrongPassword('ValidPassword123').ok, true);
  assert.equal(validateStrongPassword('SecureMasterPassword2026!').ok, true);
});

test('timingSafeEqualString matches exact strings and rejects mismatches', () => {
  assert.equal(timingSafeEqualString('alpha-secret', 'alpha-secret'), true);
  assert.equal(timingSafeEqualString('alpha-secret', 'beta-secret'), false);
  assert.equal(timingSafeEqualString('short', 'much-longer-value'), false);
});

test('signed app session token verifies cleanly, rejects tampering, and revokes on logout', () => {
  __resetAuthSecurityStateForTests();
  const { token, payload } = signAppSessionToken('uid-123', 'Accountant@School.edu.pk', 60_000);
  const verified = verifyAppSessionToken(token);
  assert.ok(verified);
  assert.equal(verified?.uid, 'uid-123');
  assert.equal(verified?.email, 'accountant@school.edu.pk');

  // Tamper signature
  assert.equal(verifyAppSessionToken(`${token}x`), null);

  // Revoke on logout
  revokeSessionJti(payload.jti, payload.exp);
  assert.equal(verifyAppSessionToken(token), null);
});

test('session cookie defaults to HttpOnly, Secure, SameSite=Strict', () => {
  const prev = process.env.ALLOW_IFRAME_SESSION_COOKIE;
  delete process.env.ALLOW_IFRAME_SESSION_COOKIE;
  try {
    const cookie = buildSessionCookie('abc', 3600_000, true);
    assert.ok(cookie.includes('HttpOnly'));
    assert.ok(cookie.includes('Secure'));
    assert.ok(cookie.includes('SameSite=Strict'));

    const cleared = buildClearSessionCookie(true);
    assert.ok(cleared.includes('Max-Age=0'));
    assert.ok(cleared.includes('HttpOnly'));
  } finally {
    if (prev !== undefined) process.env.ALLOW_IFRAME_SESSION_COOKIE = prev;
  }
});

test('CSRF helper blocks cross-origin mutations and permits same-origin or custom header', () => {
  const makeReq = (method: string, headers: Record<string, string>) =>
    ({ method, headers } as any);

  assert.equal(verifyCsrfRequest(makeReq('GET', {})), true);
  assert.equal(
    verifyCsrfRequest(makeReq('POST', { host: 'aplus-omega.vercel.app', origin: 'https://evil.example' })),
    false
  );
  assert.equal(
    verifyCsrfRequest(makeReq('POST', { host: 'aplus-omega.vercel.app' })),
    false
  );
  assert.equal(
    verifyCsrfRequest(
      makeReq('POST', { host: 'aplus-omega.vercel.app', origin: 'https://aplus-omega.vercel.app' })
    ),
    true
  );
  assert.equal(
    verifyCsrfRequest(makeReq('POST', { host: 'aplus-omega.vercel.app', 'x-requested-with': 'AccordLedger' })),
    true
  );
});

test('login lockout applies progressive delay and escalates lockout durations', () => {
  __resetAuthSecurityStateForTests();
  const id = 'user@school.edu.pk';
  const ip = '203.0.113.10';

  assert.equal(checkLoginLockout(id, ip).locked, false);
  assert.equal(recordLoginFailure(id, ip).delayMs, 0);
  assert.equal(recordLoginFailure(id, ip).delayMs, 500);
  assert.equal(recordLoginFailure(id, ip).delayMs, 1500);
  assert.equal(recordLoginFailure(id, ip).delayMs, 3000);

  const lock5 = recordLoginFailure(id, ip);
  assert.equal(lock5.locked, true);
  assert.ok(lock5.retryAfterSeconds >= 55 && lock5.retryAfterSeconds <= 60);

  // Success resets lockout state
  recordLoginSuccess(id, ip);
  assert.equal(checkLoginLockout(id, ip).locked, false);
  assert.equal(checkLoginLockout(id, ip).failedAttempts, 0);
});

test('auth router endpoints enforce lockout guard, unauthenticated session checks, and non-enumerating reset', async () => {
  __resetAuthSecurityStateForTests();
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address() as any;
    const base = `http://127.0.0.1:${address.port}/api/auth`;

    // Unauthenticated session check
    const statusRes = await fetch(`${base}/session-status`);
    assert.equal(statusRes.status, 200);
    assert.deepEqual(await statusRes.json(), { authenticated: false });

    // Session creation rejects missing token
    const missingTokenRes = await fetch(`${base}/session`, { method: 'POST' });
    assert.equal(missingTokenRes.status, 401);

    // Non-enumerating password reset request
    const resetRes = await fetch(`${base}/password-reset-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'missing@example.com' }),
    });
    assert.equal(resetRes.status, 200);
    const resetBody = await resetRes.json();
    assert.equal(resetBody.accepted, true);
    assert.ok(String(resetBody.message).startsWith('If an account matches'));

    // 5 failures trigger 429 lockout even if client claims outcome: 'success'
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`${base}/login-guard/record`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'locked@school.edu.pk', outcome: 'success' }),
      });
      assert.equal(r.status, 200);
    }
    const fifth = await fetch(`${base}/login-guard/record`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'locked@school.edu.pk', outcome: 'success' }),
    });
    assert.equal(fifth.status, 429);
    assert.equal((await fifth.json()).locked, true);

    const checkRes = await fetch(`${base}/login-guard/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'locked@school.edu.pk' }),
    });
    assert.equal((await checkRes.json()).locked, true);

    // MFA policy endpoint
    const mfaRes = await fetch(`${base}/mfa-policy`);
    assert.equal(mfaRes.status, 200);
    assert.equal((await mfaRes.json()).totpSupported, true);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('exposed credentials artifacts are removed and plaintext campus auth is disabled', async () => {
  const root = process.cwd();
  assert.equal(fs.existsSync(path.join(root, 'public', 'SYSTEM_CREDENTIALS_DIRECTORY.pdf')), false);

  const hubSrc = fs.readFileSync(path.join(root, 'src', 'components', 'PlatformSiteAdminHub.tsx'), 'utf8');
  assert.equal(hubSrc.includes('SYSTEM_CREDENTIALS_DIRECTORY.pdf'), false);

  const serverSrc = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
  assert.equal(serverSrc.includes("app.use('/api/auth', authRouter)"), true);
  assert.equal(serverSrc.includes('firebaseAdmin: getAdminConfigStatus()'), false);

  const generated = generateDynamicPassword('KH');
  assert.ok(generated.length >= 16);

  const legacyAuthRes = await authenticateDynamicCampusLogin({
    usernameOrCode: 'campus.kh',
    password: 'any',
    campuses: [],
  });
  assert.equal(legacyAuthRes.success, false);
});
