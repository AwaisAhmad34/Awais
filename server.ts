import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { tenantRouter } from './src/server/tenantApiRoutes';
import { createRateLimiter, getClientIp } from './src/server/authSecurity';
import { scanForUnsafeKeys } from './src/server/inputSecurity';
import { recordSecurityEvent } from './src/server/securityAuditLog';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Strict CORS allow-list (never wildcard "*")
const configuredOrigins = new Set(
  [
    'https://aplus-omega.vercel.app',
    ...(process.env.ALLOWED_ORIGINS || '').split(','),
  ]
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

const apiReadLimiter = createRateLimiter({
  keyPrefix: 'api-read',
  windowMs: 60 * 1000,
  max: 300,
});

const apiWriteLimiter = createRateLimiter({
  keyPrefix: 'api-write',
  windowMs: 60 * 1000,
  max: 120,
});

// Global security headers (mirrors vercel.json; avoids X-Frame-Options in non-prod iframe preview)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (isProd) {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    res.setHeader('X-Frame-Options', 'DENY');
  }
  next();
});

app.use(express.json({ limit: '1mb' }));

app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  // Strict CORS origin validation (same-origin requests or explicit allow-list only)
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim().replace(/\/+$/, '') : '';
  if (origin) {
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {
      originHost = '';
    }
    const isSameOrigin = Boolean(reqHost && originHost && originHost === reqHost);
    const isAllowed = isSameOrigin || configuredOrigins.has(origin) || (!isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
    if (!isAllowed) {
      recordSecurityEvent({
        action: 'security.cors_rejected',
        ip: getClientIp(req),
        outcome: 'denied',
        details: { origin, path: req.originalUrl },
      });
      return res.status(403).json({ error: 'CORS_ORIGIN_DENIED', message: 'Cross-origin request blocked.' });
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
  }

  // Reject prototype-pollution and NoSQL operator injection keys globally
  const bodyScan = scanForUnsafeKeys(req.body);
  const queryScan = scanForUnsafeKeys(req.query);
  if (!bodyScan.safe || !queryScan.safe) {
    recordSecurityEvent({
      action: 'security.unsafe_input_blocked',
      ip: getClientIp(req),
      outcome: 'denied',
      details: { path: req.originalUrl, reason: bodyScan.reason || queryScan.reason },
    });
    return res.status(400).json({ error: 'UNSAFE_INPUT_PAYLOAD', message: 'Request payload contains disallowed keys.' });
  }

  // Rate limit write endpoints stricter than reads
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  return (isMutation ? apiWriteLimiter : apiReadLimiter)(req, res, next);
});

import { authRouter } from './src/server/authRoutes';
import { platformRouter } from './src/server/platformOwnerRoutes';

// Authentication Session, Lockout & MFA Policy Router
app.use('/api/auth', authRouter);

// Multi-Campus Tenant Isolation & Financial Reports Access Router
app.use('/api/tenants', tenantRouter);
app.use('/api/tenant', tenantRouter);
app.use('/api/platform', platformRouter);

// Minimal public API health probe (no internal project or configuration details)
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

import { patchViteDevClient } from './scripts/patch-vite-client.js';

async function startServer() {
  if (!isProd) {
    try {
      patchViteDevClient();
    } catch (e) {
      console.warn('Could not run patchViteDevClient:', e);
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

app.use('/api', (_req, res) => res.status(404).json({ error: 'NotFound' }));
if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exitCode = 1;
  });
}
export default app;
