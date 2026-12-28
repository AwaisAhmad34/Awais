import type { Request, Response, NextFunction } from 'express';
import { getAuth } from 'firebase-admin/auth';
import { adminApp, adminDatabase, getAdminConfigStatus } from './adminFirebase';
import {
  SESSION_COOKIE_NAME,
  parseCookies,
  verifyAppSessionToken,
  verifyCsrfRequest,
} from './authSecurity';
import type { TenantContext, PermissionLevel } from '../services/tenantIsolationService';

const levels: PermissionLevel[] = [
  'level_1_platform_super_admin', 'level_2_client_super_admin',
  'level_3_main_campus_admin', 'level_4_sub_campus_admin', 'level_5_departmental_staff',
];
const VIEWER_ROLE_PATTERN = /^(viewer|auditor|senior_auditor|internal_auditor|read_only|readonly|observer)$/i;

export function contextFromMembership(uid: string, membership: any): TenantContext {
  if (!membership || membership.status !== 'active' || !levels.includes(membership.permissionLevel)) {
    throw Object.assign(new Error('Account membership is inactive or invalid.'), { statusCode: 403 });
  }
  const level = membership.permissionLevel as PermissionLevel;
  const platform = level === levels[0];
  if (!platform && (typeof membership.clientId !== 'string' || !membership.clientId)) {
    throw Object.assign(new Error('Organization membership is required.'), { statusCode: 403 });
  }
  const rawRole = typeof membership.role === 'string' && membership.role.trim()
    ? membership.role.trim()
    : level;
  const readOnly = !platform && Boolean(
    membership.readOnly === true || VIEWER_ROLE_PATTERN.test(rawRole)
  );
  return {
    userId: uid, userName: membership.name || uid, userRole: rawRole, permissionLevel: level,
    clientId: membership.clientId || '', campusId: membership.campusId || null,
    delegatedCampusIds: Array.isArray(membership.delegatedCampusIds) ? membership.delegatedCampusIds : [],
    isPlatformAdmin: platform, isClientAdmin: !readOnly && level === levels[1],
    readOnly,
  };
}
export async function requireAuthentication(req: Request, res: Response, next: NextFunction) {
  const bearerMatch = /^Bearer ([^\s]+)$/.exec(req.headers.authorization || '');
  const cookies = parseCookies(req.headers.cookie);
  const sessionCookie = cookies[SESSION_COOKIE_NAME];

  if (!bearerMatch && !sessionCookie) {
    return res.status(401).json({ error: 'AuthenticationRequired' });
  }

  // Enforce CSRF protection whenever authentication relies on cookies
  if (!bearerMatch && sessionCookie && !verifyCsrfRequest(req)) {
    return res.status(403).json({ error: 'CsrfValidationFailed' });
  }

  try {
    const app = adminApp();
    let uid = '';

    if (bearerMatch) {
      const checkRevoked = getAdminConfigStatus().mode === 'service_account_cert';
      const token = await getAuth(app).verifyIdToken(bearerMatch[1], checkRevoked);
      uid = token.uid;
    } else if (sessionCookie) {
      const appPayload = verifyAppSessionToken(sessionCookie);
      if (appPayload) {
        uid = appPayload.uid;
      } else if (getAdminConfigStatus().mode === 'service_account_cert') {
        const decoded = await getAuth(app).verifySessionCookie(sessionCookie, true);
        uid = decoded.uid;
      } else {
        return res.status(401).json({ error: 'AuthenticationRequired' });
      }
    }

    const membership = await adminDatabase()
      .collection('memberships').doc(uid).get();
    res.locals.tenantContext = contextFromMembership(uid, membership.data());
    next();
  } catch (error: any) {
    const configurationError = !error?.code?.startsWith('auth/') && !error?.statusCode;
    res.status(error.statusCode || (configurationError ? 503 : 401)).json({
      error: configurationError ? 'AuthenticationServiceUnavailable' : 'AccessDenied',
    });
  }
}
