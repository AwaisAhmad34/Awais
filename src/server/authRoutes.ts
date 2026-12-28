import { Router } from 'express';
import { getAuth } from 'firebase-admin/auth';
import { adminApp, getAdminConfigStatus } from './adminFirebase';
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_MS,
  buildClearSessionCookie,
  buildSessionCookie,
  checkLoginLockout,
  createRateLimiter,
  getClientIp,
  isSecureRequest,
  parseCookies,
  recordLoginFailure,
  recordLoginSuccess,
  revokeSessionJti,
  signAppSessionToken,
  verifyAppSessionToken,
  verifyCsrfRequest,
} from './authSecurity';
import { requireAuthentication } from './authentication';
import { listRecentSecurityEvents, recordSecurityEvent } from './securityAuditLog';

export const authRouter = Router();

const sessionRateLimit = createRateLimiter({
  keyPrefix: 'auth-session',
  windowMs: 15 * 60 * 1000,
  max: 30,
});

const loginGuardRateLimit = createRateLimiter({
  keyPrefix: 'auth-login-guard',
  windowMs: 15 * 60 * 1000,
  max: 60,
});

const resetRequestRateLimit = createRateLimiter({
  keyPrefix: 'auth-reset-request',
  windowMs: 15 * 60 * 1000,
  max: 10,
});

// Pre-login check: returns whether the identifier+IP is currently locked or delayed
authRouter.post('/login-guard/check', loginGuardRateLimit, (req, res) => {
  const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
  if (!identifier) {
    return res.status(400).json({ error: 'IDENTIFIER_REQUIRED', message: 'Email or username is required.' });
  }
  const status = checkLoginLockout(identifier, getClientIp(req));
  if (status.locked) {
    res.setHeader('Retry-After', String(status.retryAfterSeconds));
  }
  return res.json(status);
});

// Record failed login attempts only; clearing a lockout requires a verified ID token in /session
authRouter.post('/login-guard/record', loginGuardRateLimit, (req, res) => {
  const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
  if (!identifier) {
    return res.status(400).json({ error: 'IDENTIFIER_REQUIRED', message: 'Email or username is required.' });
  }
  const status = recordLoginFailure(identifier, getClientIp(req));
  recordSecurityEvent({
    action: status.locked ? 'auth.login.locked' : 'auth.login.failed',
    actorEmail: identifier.includes('@') ? identifier : undefined,
    ip: getClientIp(req),
    userAgent: String(req.headers['user-agent'] || ''),
    outcome: 'failure',
    details: { identifier, attempts: status.failedAttempts, locked: status.locked },
  });
  if (status.locked) {
    res.setHeader('Retry-After', String(status.retryAfterSeconds));
    return res.status(429).json(status);
  }
  return res.json(status);
});

// Exchange a verified Firebase ID token for a short-lived HttpOnly server session cookie
authRouter.post('/session', sessionRateLimit, async (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const bearerMatch = /^Bearer\s+([^\s]+)$/i.exec(authHeader);
  const idToken = bearerMatch?.[1] || (typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '');

  if (!idToken) {
    return res.status(401).json({ error: 'AuthenticationRequired', message: 'A verified sign-in token is required.' });
  }

  const adminConfig = getAdminConfigStatus();
  const secure = isSecureRequest(req);
  const ip = getClientIp(req);

  try {
    const auth = getAuth(adminApp());
    const decoded = await auth.verifyIdToken(idToken, adminConfig.mode === 'service_account_cert');
    const email = String(decoded.email || '').toLowerCase();

    // Clear lockout counter only after cryptographic verification succeeds
    if (email) recordLoginSuccess(email, ip);
    if (typeof req.body?.identifier === 'string' && req.body.identifier.trim()) {
      recordLoginSuccess(req.body.identifier.trim(), ip);
    }

    let cookieValue = '';
    let mode: 'firebase_session_cookie' | 'signed_app_cookie' = 'signed_app_cookie';
    const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_MS).toISOString();

    if (adminConfig.mode === 'service_account_cert') {
      try {
        cookieValue = await auth.createSessionCookie(idToken, { expiresIn: SESSION_MAX_AGE_MS });
        mode = 'firebase_session_cookie';
      } catch {
        const signed = signAppSessionToken(decoded.uid, email, SESSION_MAX_AGE_MS);
        cookieValue = signed.token;
        mode = 'signed_app_cookie';
      }
    } else {
      const signed = signAppSessionToken(decoded.uid, email, SESSION_MAX_AGE_MS);
      cookieValue = signed.token;
      mode = 'signed_app_cookie';
    }

    res.setHeader('Set-Cookie', buildSessionCookie(cookieValue, SESSION_MAX_AGE_MS, secure));
    recordSecurityEvent({
      action: 'auth.login.success',
      actorId: decoded.uid,
      actorEmail: email || undefined,
      ip,
      userAgent: String(req.headers['user-agent'] || ''),
      outcome: 'success',
      details: { mode },
    });
    return res.json({
      authenticated: true,
      mode,
      expiresAt,
      uid: decoded.uid,
    });
  } catch (err: any) {
    const isAuthErr = Boolean(err?.code?.startsWith('auth/'));
    return res.status(isAuthErr ? 401 : 503).json({
      error: isAuthErr ? 'InvalidCredentials' : 'AuthenticationServiceUnavailable',
      message: isAuthErr ? 'Could not verify sign-in token.' : 'Authentication service temporarily unavailable.',
    });
  }
});

// Check current server session status without exposing financial or profile details
authRouter.get('/session-status', async (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawCookie = cookies[SESSION_COOKIE_NAME];
  if (!rawCookie) {
    return res.json({ authenticated: false });
  }

  const appPayload = verifyAppSessionToken(rawCookie);
  if (appPayload) {
    return res.json({
      authenticated: true,
      mode: 'signed_app_cookie',
      expiresAt: new Date(appPayload.exp).toISOString(),
    });
  }

  const adminConfig = getAdminConfigStatus();
  if (adminConfig.mode === 'service_account_cert') {
    try {
      const decoded = await getAuth(adminApp()).verifySessionCookie(rawCookie, true);
      return res.json({
        authenticated: true,
        mode: 'firebase_session_cookie',
        expiresAt: decoded.exp ? new Date(decoded.exp * 1000).toISOString() : undefined,
      });
    } catch {
      return res.json({ authenticated: false });
    }
  }

  return res.json({ authenticated: false });
});

// Revoke server session cookie and invalidate refresh tokens when Admin cert is active
authRouter.post('/logout', async (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawCookie = cookies[SESSION_COOKIE_NAME];
  const secure = isSecureRequest(req);

  if (rawCookie && !verifyCsrfRequest(req)) {
    recordSecurityEvent({
      action: 'security.csrf_rejected',
      ip: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      outcome: 'denied',
      details: { path: '/api/auth/logout' },
    });
    return res.status(403).json({ error: 'CSRF_REJECTED', message: 'Invalid request origin.' });
  }

  let logoutActorId: string | undefined;
  if (rawCookie) {
    const appPayload = verifyAppSessionToken(rawCookie);
    if (appPayload) {
      logoutActorId = appPayload.uid;
      revokeSessionJti(appPayload.jti, appPayload.exp);
    } else if (getAdminConfigStatus().mode === 'service_account_cert') {
      try {
        const auth = getAuth(adminApp());
        const decoded = await auth.verifySessionCookie(rawCookie, false);
        logoutActorId = decoded.sub;
        await auth.revokeRefreshTokens(decoded.sub);
      } catch {}
    }
  }

  recordSecurityEvent({
    action: 'auth.logout',
    actorId: logoutActorId,
    ip: getClientIp(req),
    userAgent: String(req.headers['user-agent'] || ''),
    outcome: 'success',
  });
  res.setHeader('Set-Cookie', buildClearSessionCookie(secure));
  return res.json({ status: 'signed_out' });
});

// Non-enumerating password reset request hook (rate-limited)
authRouter.post('/password-reset-request', resetRequestRateLimit, (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : undefined;
  recordSecurityEvent({
    action: 'auth.password_reset_request',
    actorEmail: email && email.includes('@') ? email : undefined,
    ip: getClientIp(req),
    userAgent: String(req.headers['user-agent'] || ''),
    outcome: 'success',
  });
  return res.json({
    accepted: true,
    message: 'If an account matches that email address, a password reset link has been sent.',
  });
});

// Platform Super Admin read-only view of recent immutable security audit events
authRouter.get('/security-audit', requireAuthentication, (req, res) => {
  const ctx = res.locals.tenantContext;
  if (!ctx?.isPlatformAdmin) {
    recordSecurityEvent({
      action: 'security.permission_denied',
      actorId: ctx?.userId,
      ip: getClientIp(req),
      outcome: 'denied',
      details: { path: '/api/auth/security-audit' },
    });
    return res.status(403).json({ error: 'OWNER_REQUIRED', message: 'Platform super admin access required.' });
  }
  const limit = Number(req.query.limit) || 100;
  return res.json({ data: listRecentSecurityEvents(limit) });
});

// Expose optional TOTP 2FA availability policy
authRouter.get('/mfa-policy', (_req, res) => {
  return res.json({
    totpSupported: true,
    required: false,
    enrollmentMode: 'optional_totp',
    note: 'Users may enable TOTP authenticator apps (e.g., Google Authenticator) once Identity Platform MFA is enabled in Firebase Console.',
  });
});
