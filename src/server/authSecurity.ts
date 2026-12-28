import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';

export const SESSION_COOKIE_NAME = '__session';
export const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000; // 8 hours

// Ephemeral fallback secret keeps previews working when SESSION_SECRET is unset
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32);

function getSessionSecretKey(): Buffer {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 32) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  return EPHEMERAL_SESSION_SECRET;
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(String(a)).digest();
  const hashB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function getClientIp(req: Request): string {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return String(ip).slice(0, 64);
}

export function isSecureRequest(req: Request): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function buildSessionCookie(value: string, maxAgeMs: number, secure: boolean): string {
  const maxAgeSec = Math.max(0, Math.floor(maxAgeMs / 1000));
  const allowIframe = process.env.ALLOW_IFRAME_SESSION_COOKIE === 'true';
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (allowIframe) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    if (secure) attrs.push('Secure');
    attrs.push('SameSite=Strict');
  }
  return attrs.join('; ');
}

export function buildClearSessionCookie(secure: boolean): string {
  const allowIframe = process.env.ALLOW_IFRAME_SESSION_COOKIE === 'true';
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (allowIframe) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    if (secure) attrs.push('Secure');
    attrs.push('SameSite=Strict');
  }
  return attrs.join('; ');
}

export interface SignedAppSessionPayload {
  uid: string;
  email: string;
  jti: string;
  iat: number;
  exp: number;
  kind: 'app';
}

const revokedJtis = new Map<string, number>();

function pruneRevokedJtis(now: number) {
  if (revokedJtis.size < 2000) return;
  for (const [jti, exp] of revokedJtis.entries()) {
    if (exp <= now) revokedJtis.delete(jti);
  }
}

export function revokeSessionJti(jti: string, expMs: number = Date.now() + SESSION_MAX_AGE_MS): void {
  if (!jti) return;
  const now = Date.now();
  pruneRevokedJtis(now);
  revokedJtis.set(jti, Math.max(expMs, now + 60_000));
}

export function isSessionJtiRevoked(jti?: string): boolean {
  if (!jti) return false;
  const exp = revokedJtis.get(jti);
  if (!exp) return false;
  if (exp <= Date.now()) {
    revokedJtis.delete(jti);
    return false;
  }
  return true;
}

export function signAppSessionToken(uid: string, email: string, maxAgeMs: number = SESSION_MAX_AGE_MS): {
  token: string;
  payload: SignedAppSessionPayload;
} {
  const now = Date.now();
  const payload: SignedAppSessionPayload = {
    uid,
    email: String(email || '').toLowerCase(),
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: now + maxAgeMs,
    kind: 'app',
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecretKey())
    .update(encodedPayload)
    .digest('base64url');
  return {
    token: `app.${encodedPayload}.${signature}`,
    payload,
  };
}

export function verifyAppSessionToken(token: string): SignedAppSessionPayload | null {
  if (!token || typeof token !== 'string' || !token.startsWith('app.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const encodedPayload = parts[1];
  const providedSig = parts[2];
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecretKey())
    .update(encodedPayload)
    .digest('base64url');
  if (!timingSafeEqualString(providedSig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as SignedAppSessionPayload;
    if (
      !parsed ||
      parsed.kind !== 'app' ||
      typeof parsed.uid !== 'string' ||
      !parsed.uid ||
      typeof parsed.jti !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Date.now()) return null;
    if (isSessionJtiRevoked(parsed.jti)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isMutatingMethod(method: string): boolean {
  const upper = String(method || '').toUpperCase();
  return upper === 'POST' || upper === 'PUT' || upper === 'PATCH' || upper === 'DELETE';
}

export function verifyCsrfRequest(req: Request): boolean {
  if (!isMutatingMethod(req.method)) return true;

  // Custom request header cannot be set cross-site without CORS preflight approval
  const requestedWith = String(req.headers['x-requested-with'] || '').trim();
  if (requestedWith.length > 0) return true;

  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!expectedHost) return false;

  const originHeader = String(req.headers.origin || '').trim();
  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      return originHost === expectedHost;
    } catch {
      return false;
    }
  }

  const refererHeader = String(req.headers.referer || '').trim();
  if (refererHeader) {
    try {
      const refererHost = new URL(refererHeader).host.toLowerCase();
      return refererHost === expectedHost;
    } catch {
      return false;
    }
  }

  return false;
}

export function validateStrongPassword(password: unknown): { ok: true } | { ok: false; message: string } {
  if (typeof password !== 'string') {
    return { ok: false, message: 'Password must be a valid text string.' };
  }
  if (password.length < 12) {
    return { ok: false, message: 'Password must be at least 12 characters long.' };
  }
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  if (!hasLower || !hasUpper || !hasDigit) {
    return {
      ok: false,
      message: 'Password must include uppercase letters, lowercase letters, and numbers.',
    };
  }
  return { ok: true };
}

// Bounded sliding-window rate limiter
interface RateBucket {
  timestamps: number[];
}

export function createRateLimiter(options: {
  keyPrefix: string;
  windowMs: number;
  max: number;
  maxKeys?: number;
}) {
  const buckets = new Map<string, RateBucket>();
  const maxKeys = options.maxKeys || 5000;

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const key = `${options.keyPrefix}:${getClientIp(req)}`;

    if (buckets.size >= maxKeys) {
      for (const [k, b] of buckets.entries()) {
        const fresh = b.timestamps.filter((t) => t > cutoff);
        if (fresh.length === 0) buckets.delete(k);
        else b.timestamps = fresh;
      }
      if (buckets.size >= maxKeys) {
        const firstKey = buckets.keys().next().value;
        if (firstKey) buckets.delete(firstKey);
      }
    }

    const existing = buckets.get(key) || { timestamps: [] };
    existing.timestamps = existing.timestamps.filter((t) => t > cutoff);

    if (existing.timestamps.length >= options.max) {
      const oldest = existing.timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: 'RATE_LIMITED',
        message: `Too many requests. Please wait ${retryAfterSec} seconds and try again.`,
        retryAfterSeconds: retryAfterSec,
      });
    }

    existing.timestamps.push(now);
    buckets.set(key, existing);
    next();
  };
}

// Account lockout & progressive delay tracker (bounded memory)
interface LockoutEntry {
  failedAttempts: number;
  lockedUntilMs: number;
  lastAttemptMs: number;
}

const lockoutMap = new Map<string, LockoutEntry>();
const LOCKOUT_MAX_ENTRIES = 10_000;
const LOCKOUT_RESET_IDLE_MS = 2 * 60 * 60 * 1000; // reset counters after 2h idle

function normalizeLockoutKey(identifier: string, ip: string): string {
  const cleanId = String(identifier || '').trim().toLowerCase().slice(0, 128);
  const cleanIp = String(ip || 'unknown').trim().slice(0, 64);
  return `${cleanId}|${cleanIp}`;
}

function pruneLockoutMap(now: number) {
  if (lockoutMap.size < LOCKOUT_MAX_ENTRIES) return;
  for (const [k, entry] of lockoutMap.entries()) {
    if (entry.lockedUntilMs <= now && now - entry.lastAttemptMs > LOCKOUT_RESET_IDLE_MS) {
      lockoutMap.delete(k);
    }
  }
  if (lockoutMap.size >= LOCKOUT_MAX_ENTRIES) {
    const firstKey = lockoutMap.keys().next().value;
    if (firstKey) lockoutMap.delete(firstKey);
  }
}

function computeDelayMs(failedAttempts: number): number {
  if (failedAttempts <= 1) return 0;
  if (failedAttempts === 2) return 500;
  if (failedAttempts === 3) return 1500;
  return 3000;
}

function computeLockoutDurationMs(failedAttempts: number): number {
  if (failedAttempts >= 15) return 60 * 60 * 1000; // 1 hour
  if (failedAttempts >= 10) return 15 * 60 * 1000; // 15 minutes
  if (failedAttempts >= 5) return 60 * 1000; // 1 minute
  return 0;
}

export interface LockoutStatus {
  locked: boolean;
  retryAfterSeconds: number;
  delayMs: number;
  failedAttempts: number;
}

export function checkLoginLockout(identifier: string, ip: string): LockoutStatus {
  const now = Date.now();
  const key = normalizeLockoutKey(identifier, ip);
  const entry = lockoutMap.get(key);
  if (!entry) {
    return { locked: false, retryAfterSeconds: 0, delayMs: 0, failedAttempts: 0 };
  }
  if (entry.lockedUntilMs <= now && now - entry.lastAttemptMs > LOCKOUT_RESET_IDLE_MS) {
    lockoutMap.delete(key);
    return { locked: false, retryAfterSeconds: 0, delayMs: 0, failedAttempts: 0 };
  }
  if (entry.lockedUntilMs > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntilMs - now) / 1000)),
      delayMs: 0,
      failedAttempts: entry.failedAttempts,
    };
  }
  return {
    locked: false,
    retryAfterSeconds: 0,
    delayMs: computeDelayMs(entry.failedAttempts),
    failedAttempts: entry.failedAttempts,
  };
}

export function recordLoginFailure(identifier: string, ip: string): LockoutStatus {
  const now = Date.now();
  pruneLockoutMap(now);
  const key = normalizeLockoutKey(identifier, ip);
  const prev = lockoutMap.get(key);
  const baseCount =
    prev && now - prev.lastAttemptMs <= LOCKOUT_RESET_IDLE_MS ? prev.failedAttempts : 0;
  const failedAttempts = baseCount + 1;
  const lockDuration = computeLockoutDurationMs(failedAttempts);
  const lockedUntilMs = lockDuration > 0 ? now + lockDuration : 0;

  lockoutMap.set(key, {
    failedAttempts,
    lockedUntilMs,
    lastAttemptMs: now,
  });

  if (lockedUntilMs > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil(lockDuration / 1000)),
      delayMs: 0,
      failedAttempts,
    };
  }
  return {
    locked: false,
    retryAfterSeconds: 0,
    delayMs: computeDelayMs(failedAttempts),
    failedAttempts,
  };
}

export function recordLoginSuccess(identifier: string, ip: string): void {
  const key = normalizeLockoutKey(identifier, ip);
  lockoutMap.delete(key);
}

export function __resetAuthSecurityStateForTests(): void {
  lockoutMap.clear();
  revokedJtis.clear();
}
