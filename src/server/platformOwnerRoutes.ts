import { Router } from 'express';
import { adminDatabase, adminApp, getAdminConfigStatus } from './adminFirebase';
import { getAuth } from 'firebase-admin/auth';
import {
  SESSION_COOKIE_NAME,
  createRateLimiter,
  getClientIp,
  parseCookies,
  timingSafeEqualString,
  validateStrongPassword,
  verifyAppSessionToken,
  verifyCsrfRequest,
} from './authSecurity';

export const platformRouter = Router();

const bootstrapRateLimit = createRateLimiter({
  keyPrefix: 'platform-bootstrap',
  windowMs: 15 * 60 * 1000,
  max: 10,
});

const adminMutationRateLimit = createRateLimiter({
  keyPrefix: 'platform-admin-write',
  windowMs: 15 * 60 * 1000,
  max: 60,
});

const resolveLoginRateLimit = createRateLimiter({
  keyPrefix: 'platform-resolve-login',
  windowMs: 15 * 60 * 1000,
  max: 30,
});

// Check if Platform Owner has already been initialized in trusted environment
platformRouter.get('/owner-status', async (_req, res) => {
  const adminConfig = getAdminConfigStatus();
  if (adminConfig.mode !== 'service_account_cert') {
    return res.json({ initialized: false, mode: 'client_delegation' });
  }

  try {
    const db = adminDatabase();
    const docSnap = await db.collection('system_state').doc('platform_owner_registry').get();
    if (docSnap.exists && docSnap.data()?.isInitialized) {
      return res.json({
        initialized: true,
        initializedAt: docSnap.data()?.initializedAt || null,
      });
    }
    return res.json({ initialized: false });
  } catch {
    return res.json({ initialized: false, mode: 'client_delegation' });
  }
});

// Transactional server-side bootstrap of the Level 1 Platform Super Admin
platformRouter.post('/bootstrap-owner', bootstrapRateLimit, async (req, res) => {
  const { email, password, name, bootstrapSecret } = req.body || {};

  if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return res.status(400).json({ error: 'INVALID_EMAIL', message: 'A valid email address is required.' });
  }
  const passwordCheck = validateStrongPassword(password);
  if (!passwordCheck.ok) {
    return res.status(400).json({ error: 'WEAK_PASSWORD', message: passwordCheck.message });
  }

  const cleanEmail = email.trim().toLowerCase();

  // If server does not have dedicated service account credentials configured,
  // delegate owner bootstrapping securely to client SDK via Firestore rules
  const adminConfig = getAdminConfigStatus();
  if (adminConfig.mode !== 'service_account_cert') {
    return res.status(200).json({
      status: 'client_fallback',
      mode: 'client_delegation',
      message: 'Server Admin SDK in delegation mode. Client SDK authorized to establish owner credentials.',
    });
  }

  const db = adminDatabase();
  const auth = getAuth(adminApp());

  // Enforce BOOTSTRAP_SECRET with constant-time comparison (required in production)
  const expectedSecret = process.env.BOOTSTRAP_SECRET?.trim() || '';
  if (process.env.NODE_ENV === 'production' && !expectedSecret) {
    return res.status(503).json({
      error: 'BOOTSTRAP_SECRET_REQUIRED',
      message: 'Configure BOOTSTRAP_SECRET in environment variables before running owner setup in production.',
    });
  }
  if (expectedSecret) {
    const provided = typeof bootstrapSecret === 'string' ? bootstrapSecret : '';
    if (!provided || !timingSafeEqualString(provided, expectedSecret)) {
      await db.collection('campus_login_activities').add({
        action: 'PLATFORM_OWNER_BOOTSTRAP_REJECTED',
        reason: 'INVALID_BOOTSTRAP_SECRET',
        userName: typeof name === 'string' ? name.slice(0, 80) : 'Anonymous Attempt',
        userEmail: cleanEmail,
        ipAddress: getClientIp(req),
        status: 'rejected',
        timestamp: new Date().toISOString(),
      }).catch(() => {});
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Valid installation bootstrap secret required.' });
    }
  }

  try {
    const registryRef = db.collection('system_state').doc('platform_owner_registry');

    let ownerUid = '';
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(registryRef);
      if (snap.exists && snap.data()?.isInitialized) {
        throw new Error('ALREADY_INITIALIZED');
      }

      try {
        const existing = await auth.getUserByEmail(cleanEmail);
        ownerUid = existing.uid;
        await auth.updateUser(ownerUid, {
          password,
          displayName: typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : 'Platform Super Admin (Site Owner)',
        });
      } catch (userErr: any) {
        if (userErr.code === 'auth/user-not-found') {
          const created = await auth.createUser({
            email: cleanEmail,
            password,
            displayName: typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : 'Platform Super Admin (Site Owner)',
          });
          ownerUid = created.uid;
        } else {
          throw userErr;
        }
      }

      const membershipRef = db.collection('memberships').doc(ownerUid);
      tx.set(
        membershipRef,
        {
          name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : 'Platform Super Admin (Site Owner)',
          email: cleanEmail,
          permissionLevel: 'level_1_platform_super_admin',
          clientId: null,
          campusId: null,
          status: 'active',
          allowedModules: ['all'],
          delegatedCampusIds: ['all'],
          isPlatformAdmin: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      tx.set(registryRef, {
        isInitialized: true,
        ownerUid,
        ownerEmail: cleanEmail,
        initializedAt: new Date().toISOString(),
      });
    });

    await db.collection('campus_login_activities').add({
      action: 'PLATFORM_OWNER_BOOTSTRAP_SUCCESS',
      userName: typeof name === 'string' ? name.slice(0, 80) : 'Platform Super Admin',
      userEmail: cleanEmail,
      userRole: 'level_1_platform_super_admin',
      ipAddress: getClientIp(req),
      status: 'success',
      timestamp: new Date().toISOString(),
      remarks: 'Platform owner account provisioned transactionally via server bootstrap.',
    }).catch(() => {});

    return res.status(201).json({
      status: 'success',
      message: 'Platform owner account initialized successfully in trusted server environment.',
      email: cleanEmail,
      uid: ownerUid,
    });
  } catch (err: any) {
    if (err.message === 'ALREADY_INITIALIZED') {
      await db.collection('campus_login_activities').add({
        action: 'PLATFORM_OWNER_BOOTSTRAP_REJECTED',
        reason: 'ALREADY_INITIALIZED',
        userEmail: cleanEmail,
        ipAddress: getClientIp(req),
        status: 'rejected',
        timestamp: new Date().toISOString(),
        remarks: 'Rejected duplicate platform owner initialization.',
      }).catch(() => {});

      return res.status(409).json({
        error: 'ALREADY_INITIALIZED',
        message: 'Platform owner account has already been established. Privilege updates require reauthentication.',
      });
    }

    if (err.code === 7 || err.message?.includes('PERMISSION_DENIED') || err.message?.includes('Missing or insufficient permissions')) {
      return res.status(200).json({
        status: 'client_fallback',
        mode: 'client_delegation',
        message: 'Server operating in delegation mode. Client SDK authorized to establish owner credentials.',
      });
    }

    console.warn('Server platform owner bootstrap warning:', err?.message || err);
    return res.status(500).json({
      error: 'BOOTSTRAP_FAILED',
      message: 'Platform owner setup could not be completed on server.',
    });
  }
});

interface VerifiedAdminCaller {
  ok: true;
  uid: string;
  level: string;
  isLevel1: boolean;
  clientId: string | null;
}

async function verifyPlatformAdminCaller(
  req: any,
  requireLevel1Only: boolean = false
): Promise<VerifiedAdminCaller | { ok: false; status: number; error: string; message: string }> {
  const authHeader = String(req.headers?.authorization || '');
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const cookies = parseCookies(req.headers?.cookie);
  const sessionCookie = cookies[SESSION_COOKIE_NAME];

  if (!bearerMatch && !sessionCookie) {
    return {
      ok: false,
      status: 401,
      error: 'UNAUTHORIZED',
      message: 'Authentication token required for platform administration endpoint.',
    };
  }

  if (!bearerMatch && sessionCookie && !verifyCsrfRequest(req)) {
    return {
      ok: false,
      status: 403,
      error: 'CSRF_REJECTED',
      message: 'Invalid request origin for cookie-authenticated action.',
    };
  }

  try {
    const auth = getAuth(adminApp());
    const checkRevoked = getAdminConfigStatus().mode === 'service_account_cert';
    let uid = '';

    if (bearerMatch) {
      const decoded = await auth.verifyIdToken(bearerMatch[1].trim(), checkRevoked);
      uid = decoded.uid;
    } else if (sessionCookie) {
      const appPayload = verifyAppSessionToken(sessionCookie);
      if (appPayload) {
        uid = appPayload.uid;
      } else {
        const decoded = await auth.verifySessionCookie(sessionCookie, true);
        uid = decoded.uid;
      }
    }

    const db = adminDatabase();
    const mSnap = await db.collection('memberships').doc(uid).get();
    const mData = mSnap.data();

    let permissionLevel = String(mData?.permissionLevel || '');
    let status = String(mData?.status || 'active');
    let isPlatformAdmin = Boolean(mData?.isPlatformAdmin);
    let clientId: string | null = mData?.clientId ? String(mData.clientId) : null;

    if (!mSnap.exists) {
      const guSnap = await db.collection('global_users').where('uid', '==', uid).limit(1).get();
      if (!guSnap.empty) {
        const guData = guSnap.docs[0].data();
        permissionLevel = String(guData?.permissionLevel || '');
        status = String(guData?.status || 'active');
        isPlatformAdmin = Boolean(guData?.isSuperAdmin);
        clientId = guData?.clientId ? String(guData.clientId) : null;
      } else {
        return { ok: false, status: 403, error: 'FORBIDDEN', message: 'Caller membership not found.' };
      }
    }

    if (status !== 'active') {
      return { ok: false, status: 403, error: 'FORBIDDEN', message: 'Caller account is inactive or suspended.' };
    }

    const isLevel1 = isPlatformAdmin || permissionLevel === 'level_1_platform_super_admin';
    const isAdminTier =
      isLevel1 ||
      permissionLevel === 'level_2_client_super_admin' ||
      permissionLevel === 'level_3_main_campus_admin';

    if (requireLevel1Only ? !isLevel1 : !isAdminTier) {
      return { ok: false, status: 403, error: 'FORBIDDEN', message: 'Insufficient privilege level.' };
    }

    if (!isLevel1 && !clientId) {
      return { ok: false, status: 403, error: 'FORBIDDEN', message: 'Organization binding required.' };
    }

    return {
      ok: true,
      uid,
      level: permissionLevel || (isLevel1 ? 'level_1_platform_super_admin' : 'admin'),
      isLevel1,
      clientId,
    };
  } catch {
    return { ok: false, status: 401, error: 'INVALID_TOKEN', message: 'Invalid or expired authentication token.' };
  }
}

async function getTargetUserScope(db: FirebaseFirestore.Firestore, targetUid: string): Promise<{
  isLevel1: boolean;
  clientId: string | null;
  exists: boolean;
}> {
  const mSnap = await db.collection('memberships').doc(targetUid).get();
  if (mSnap.exists) {
    const d = mSnap.data() || {};
    return {
      exists: true,
      isLevel1: Boolean(d.isPlatformAdmin || d.permissionLevel === 'level_1_platform_super_admin'),
      clientId: d.clientId ? String(d.clientId) : null,
    };
  }
  const guSnap = await db.collection('global_users').where('uid', '==', targetUid).limit(1).get();
  if (!guSnap.empty) {
    const d = guSnap.docs[0].data() || {};
    return {
      exists: true,
      isLevel1: Boolean(d.isSuperAdmin || d.permissionLevel === 'level_1_platform_super_admin'),
      clientId: d.clientId ? String(d.clientId) : null,
    };
  }
  return { exists: false, isLevel1: false, clientId: null };
}

// Endpoint to reset owner registry — strictly requires Level 1 auth once initialized
platformRouter.post('/reset-scratch', adminMutationRateLimit, async (req, res) => {
  const adminConfig = getAdminConfigStatus();
  if (adminConfig.mode !== 'service_account_cert') {
    if (process.env.NODE_ENV === 'production') {
      return res.status(503).json({
        error: 'SERVICE_UNAVAILABLE',
        message: 'Server Admin SDK credentials are required to reset the owner registry in production.',
      });
    }
    return res.json({ status: 'success', message: 'Client reset authorized in development mode.', mode: 'client_delegation' });
  }

  try {
    const db = adminDatabase();
    const registryRef = db.collection('system_state').doc('platform_owner_registry');
    const regSnap = await registryRef.get();
    if (regSnap.exists && regSnap.data()?.isInitialized) {
      const authCheck = await verifyPlatformAdminCaller(req, true);
      if (!authCheck.ok) {
        return res.status(authCheck.status).json({ error: authCheck.error, message: authCheck.message });
      }
    }

    await registryRef.set({
      isInitialized: false,
      ownerUid: null,
      ownerEmail: null,
      resetAt: new Date().toISOString(),
    });

    await db.collection('campus_login_activities').add({
      action: 'PLATFORM_RESET_FROM_SCRATCH',
      ipAddress: getClientIp(req),
      status: 'success',
      timestamp: new Date().toISOString(),
      remarks: 'Platform owner registry reset for clean scratch setup.',
    }).catch(() => {});

    return res.json({ status: 'success', message: 'Platform owner and user registry cleared. Ready to create from scratch.' });
  } catch {
    return res.status(503).json({
      error: 'RESET_FAILED',
      message: 'Could not reset platform registry on the server.',
    });
  }
});

// Provision or update a Firebase Auth user account with strict tenant isolation
platformRouter.post('/provision-user', adminMutationRateLimit, async (req, res) => {
  const { email, previousEmail, uid: requestedUid, password, displayName, clientId: requestedClientId } = req.body || {};
  if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return res.status(400).json({ error: 'INVALID_EMAIL', message: 'Valid email required.' });
  }

  const adminConfig = getAdminConfigStatus();
  if (adminConfig.mode !== 'service_account_cert') {
    return res.status(200).json({
      status: 'client_fallback',
      mode: 'client_delegation',
      message: 'Server Admin SDK in delegation mode. Client provisioning authorized.',
    });
  }

  const authCheck = await verifyPlatformAdminCaller(req, false);
  if (!authCheck.ok) {
    return res.status(authCheck.status).json({ error: authCheck.error, message: authCheck.message });
  }

  // Non-Level-1 admins can only provision users inside their own organization
  if (!authCheck.isLevel1 && requestedClientId && String(requestedClientId) !== authCheck.clientId) {
    return res.status(403).json({
      error: 'FORBIDDEN_TENANT_SCOPE',
      message: 'You cannot manage user accounts outside your organization.',
    });
  }

  try {
    const cleanEmail = email.trim().toLowerCase();
    const cleanPrevEmail =
      typeof previousEmail === 'string' && previousEmail.includes('@')
        ? previousEmail.trim().toLowerCase()
        : '';
    const db = adminDatabase();
    const auth = getAuth(adminApp());
    let resolvedUid = '';

    let existingUser: any = null;
    if (requestedUid && typeof requestedUid === 'string') {
      try {
        existingUser = await auth.getUser(requestedUid.trim());
      } catch {}
    }
    if (!existingUser && cleanPrevEmail) {
      try {
        existingUser = await auth.getUserByEmail(cleanPrevEmail);
      } catch {}
    }
    if (!existingUser) {
      try {
        existingUser = await auth.getUserByEmail(cleanEmail);
      } catch (lookupErr: any) {
        if (lookupErr?.code !== 'auth/user-not-found') {
          throw lookupErr;
        }
      }
    }

    if (existingUser) {
      resolvedUid = existingUser.uid;
      if (!authCheck.isLevel1) {
        const targetScope = await getTargetUserScope(db, resolvedUid);
        if (!targetScope.exists || targetScope.isLevel1 || targetScope.clientId !== authCheck.clientId) {
          return res.status(403).json({
            error: 'FORBIDDEN_TENANT_SCOPE',
            message: 'You cannot modify accounts belonging to another organization or platform administrator.',
          });
        }
      }

      const updates: Record<string, any> = {};
      if (cleanEmail && existingUser.email?.toLowerCase() !== cleanEmail) {
        updates.email = cleanEmail;
      }
      if (displayName && typeof displayName === 'string') {
        updates.displayName = displayName.trim().slice(0, 80);
      }
      if (password !== undefined && password !== null && password !== '') {
        const pwCheck = validateStrongPassword(password);
        if (!pwCheck.ok) {
          return res.status(400).json({ error: 'WEAK_PASSWORD', message: pwCheck.message });
        }
        updates.password = password;
      }
      if (Object.keys(updates).length > 0) {
        await auth.updateUser(resolvedUid, updates);
      }
    } else {
      const pwCheck = validateStrongPassword(password);
      if (!pwCheck.ok) {
        return res.status(400).json({ error: 'WEAK_PASSWORD', message: pwCheck.message });
      }
      const created = await auth.createUser({
        email: cleanEmail,
        password,
        displayName: typeof displayName === 'string' && displayName.trim() ? displayName.trim().slice(0, 80) : undefined,
      });
      resolvedUid = created.uid;
    }

    return res.status(200).json({
      status: 'success',
      uid: resolvedUid,
      email: cleanEmail,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'PROVISION_FAILED',
      message: err?.code?.startsWith('auth/') ? 'Account provisioning failed in authentication service.' : 'Could not provision user account.',
    });
  }
});

// Delete a user from Firebase Auth with strict tenant isolation and self-delete protection
platformRouter.delete('/users/:uid', adminMutationRateLimit, async (req, res) => {
  const { uid } = req.params;
  const adminConfig = getAdminConfigStatus();
  if (adminConfig.mode !== 'service_account_cert' || !uid) {
    return res.status(200).json({
      status: 'client_fallback',
      mode: 'client_delegation',
    });
  }

  const authCheck = await verifyPlatformAdminCaller(req, false);
  if (!authCheck.ok) {
    return res.status(authCheck.status).json({ error: authCheck.error, message: authCheck.message });
  }

  if (uid === authCheck.uid) {
    return res.status(400).json({
      error: 'SELF_DELETE_BLOCKED',
      message: 'You cannot delete your own active administrator account.',
    });
  }

  try {
    const db = adminDatabase();
    if (!authCheck.isLevel1) {
      const targetScope = await getTargetUserScope(db, uid);
      if (!targetScope.exists || targetScope.isLevel1 || targetScope.clientId !== authCheck.clientId) {
        return res.status(403).json({
          error: 'FORBIDDEN_TENANT_SCOPE',
          message: 'You cannot delete accounts belonging to another organization or platform administrator.',
        });
      }
    }

    const auth = getAuth(adminApp());
    await auth.deleteUser(uid);
    return res.json({ status: 'success', deletedUid: uid });
  } catch {
    return res.status(500).json({
      error: 'DELETE_FAILED',
      message: 'Could not delete the requested user account.',
    });
  }
});

// Rate-limited login identifier resolver (suppresses suspended/missing differences to prevent enumeration)
platformRouter.post('/resolve-login', resolveLoginRateLimit, async (req, res) => {
  const { identifier } = req.body || {};
  const adminConfig = getAdminConfigStatus();
  if (adminConfig.mode !== 'service_account_cert' || !identifier || typeof identifier !== 'string') {
    return res.json({ found: false, mode: 'client_delegation' });
  }

  try {
    const rawClean = identifier.trim().toLowerCase().replace(/\s+/g, '');
    const normalizedKey = rawClean.replace(/[^a-z0-9._-]/g, '_');
    const keys = rawClean.includes('@')
      ? [`email_${normalizedKey}`]
      : Array.from(new Set([normalizedKey, rawClean].filter(Boolean)));
    const db = adminDatabase();

    for (const key of keys) {
      const dirSnap = await db.collection('login_directory').doc(key).get();
      if (dirSnap.exists && (dirSnap.data()?.authEmail || dirSnap.data()?.email)) {
        const dirData = dirSnap.data();
        const dirStatus = String(dirData?.status || 'active').toLowerCase();
        if (dirStatus === 'suspended' || dirStatus === 'inactive') {
          return res.json({ found: false });
        }
        const resolvedEmail = String(dirData?.email || dirData?.authEmail).toLowerCase();
        const resolvedAuthEmail = String(dirData?.authEmail || dirData?.email).toLowerCase();
        return res.json({ found: true, email: resolvedEmail, authEmail: resolvedAuthEmail });
      }
    }

    const qField = rawClean.includes('@') ? 'email' : 'username';
    const qSnap = await db.collection('global_users').where(qField, '==', rawClean).limit(1).get();
    if (!qSnap.empty && (qSnap.docs[0].data()?.authEmail || qSnap.docs[0].data()?.email)) {
      const guData = qSnap.docs[0].data();
      const guStatus = String(guData?.status || 'active').toLowerCase();
      if (guStatus === 'suspended' || guStatus === 'inactive') {
        return res.json({ found: false });
      }
      return res.json({
        found: true,
        email: String(guData.email || guData.authEmail).toLowerCase(),
        authEmail: String(guData.authEmail || guData.email).toLowerCase(),
      });
    }
    return res.json({ found: false });
  } catch {
    return res.json({ found: false, mode: 'client_delegation' });
  }
});
