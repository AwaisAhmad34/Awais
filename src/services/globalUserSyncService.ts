import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  updatePassword,
  onAuthStateChanged,
  type Auth,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { db, auth } from '../firebase';
import { handleFirestoreError, OperationType } from './firestoreErrorHandler';
import { getDefaultModulesForRole, isUserReadOnlyRole } from './rolePresets';

export interface GlobalUserRecord {
  id: string;
  uid?: string | null;
  username: string;
  name: string;
  email: string;
  authEmail?: string;
  role: string;
  permissionLevel: string;
  isSuperAdmin: boolean;
  clientId: string | null;
  campusId: string | null;
  campusName?: string;
  permittedCampusIds: string[];
  delegatedSubCampusIds: string[];
  allowedModules: string[];
  status: 'active' | 'inactive' | 'suspended';
  designation?: string;
  departmentalRole?: string;
  readOnly?: boolean;
  syncedToCloud: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProvisionGlobalUserInput {
  id?: string;
  uid?: string | null;
  username: string;
  previousUsername?: string;
  name: string;
  email?: string;
  previousEmail?: string;
  authEmail?: string;
  password?: string;
  role?: string;
  permissionLevel?: string;
  isSuperAdmin?: boolean;
  clientId?: string | null;
  campusId?: string | null;
  campusName?: string;
  permittedCampusIds?: string[];
  delegatedSubCampusIds?: string[];
  allowedModules?: string[];
  status?: 'active' | 'inactive' | 'suspended';
  designation?: string;
  departmentalRole?: string;
  readOnly?: boolean;
}

export interface ProvisionGlobalUserResult {
  userRecord: GlobalUserRecord;
  uid: string | null;
  authProvisioned: boolean;
  authErrorCode?: string;
  warning?: string;
}

/**
 * Generates a unique valid RFC email subaddress for Firebase Auth password rotation in client-delegation mode.
 */
function buildRotatedAuthEmail(displayEmail: string): string {
  const clean = normalizeEmailKey(displayEmail);
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  const rawLocal = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const baseLocal = rawLocal.replace(/\+cred[a-z0-9]+$/i, '');
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  return `${baseLocal}+cred${suffix}@${domain}`;
}

/**
 * Synchronizes a canonical GlobalUserRecord synchronously into localStorage (`ams_users_v5_clean`)
 * so session resolution and username lookup reflect newly created/updated accounts immediately.
 */
export function syncUserRecordToLocalStorageCache(userRecord: GlobalUserRecord): void {
  if (typeof window === 'undefined' || !window.localStorage || !userRecord) return;
  try {
    if (isLegacyPlaceholderAdmin(userRecord)) return;
    const raw = window.localStorage.getItem('ams_users_v5_clean');
    const parsed = raw ? JSON.parse(raw) : [];
    const existingList = Array.isArray(parsed) ? parsed : [];
    const targetId = String(userRecord.id || '').trim();
    const targetUsername = normalizeUsernameKey(userRecord.username || '');
    const targetEmail = normalizeEmailKey(userRecord.email || '');
    const targetAuthEmail = normalizeEmailKey(userRecord.authEmail || '');

    const filtered = existingList.filter((u: any) => {
      if (!u || typeof u !== 'object') return false;
      if (isLegacyPlaceholderAdmin(u)) return false;
      const uId = String(u.id || '').trim();
      const uName = normalizeUsernameKey(u.username || '');
      const uEmail = normalizeEmailKey(u.email || '');
      const uAuthEmail = normalizeEmailKey(u.authEmail || '');
      if (targetId && uId === targetId) return false;
      if (targetUsername && uName === targetUsername) return false;
      if (targetEmail && uEmail === targetEmail) return false;
      if (targetAuthEmail && uAuthEmail && uAuthEmail === targetAuthEmail) return false;
      return true;
    });

    const sanitizedCopy = { ...userRecord };
    window.localStorage.setItem('ams_users_v5_clean', JSON.stringify([sanitizedCopy, ...filtered]));
  } catch {}
}

const PROVISIONING_APP_NAME = 'UserProvisioningApp';

function getProvisioningApp(): FirebaseApp {
  const existing = getApps().find((a) => a.name === PROVISIONING_APP_NAME);
  if (existing) return existing;
  return initializeApp(firebaseConfig, PROVISIONING_APP_NAME);
}

function getProvisioningAuth(): Auth {
  const appInstance = getProvisioningApp();
  try {
    return initializeAuth(appInstance, {
      persistence: inMemoryPersistence,
    });
  } catch {
    const secondary = getAuth(appInstance);
    setPersistence(secondary, inMemoryPersistence).catch(() => {});
    return secondary;
  }
}

export function normalizeUsernameKey(username: string): string {
  return (username || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9._-]/g, '_');
}

async function getAuthBearerHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = await auth.currentUser?.getIdToken?.();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {}
  return headers;
}

function normalizePermissionLevel(level?: string, role?: string, isSuperAdmin?: boolean): string {
  if (level) {
    if (level === 'level_2_client_admin') return 'level_2_client_super_admin';
    if (level === 'level_3_sub_campus_admin') return 'level_4_sub_campus_admin';
    if (level === 'level_5_departmental_user') return 'level_5_departmental_staff';
    return level;
  }
  if (isSuperAdmin || role === 'level_1_platform_super_admin' || role === 'admin' || role === 'super_admin') {
    return 'level_1_platform_super_admin';
  }
  if (role === 'level_2_client_super_admin') return 'level_2_client_super_admin';
  if (role === 'level_3_main_campus_admin') return 'level_3_main_campus_admin';
  if (role === 'level_3_sub_campus_admin' || role === 'level_4_sub_campus_admin' || role === 'campus_admin') {
    return 'level_4_sub_campus_admin';
  }
  return 'level_5_departmental_staff';
}

export function normalizeEmailKey(email?: string | null): string {
  return (email || '').trim().toLowerCase();
}

export function isLegacyPlaceholderAdmin(user: any): boolean {
  if (!user || typeof user !== 'object') return false;
  return (
    user.id === 'user-admin' &&
    normalizeUsernameKey(user.username || '') === 'admin' &&
    normalizeEmailKey(user.email || '') === 'admin@aschoolsystem.edu.pk'
  );
}

function parseIsoMs(val: any): number {
  if (!val) return 0;
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : 0;
}

function toCanonicalGlobalUser(raw: any): GlobalUserRecord {
  const cleanUsername = normalizeUsernameKey(raw?.username || raw?.email?.split?.('@')?.[0] || raw?.id || 'user') || 'user';
  const resolvedLevel = normalizePermissionLevel(raw?.permissionLevel, raw?.role, raw?.isSuperAdmin);
  const isLevel1 = resolvedLevel === 'level_1_platform_super_admin' || Boolean(raw?.isSuperAdmin);
  const resolvedEmail = normalizeEmailKey(raw?.email) || `${cleanUsername}@institution.edu.pk`;
  const createdAt = raw?.createdAt ? String(raw.createdAt) : '1970-01-01T00:00:00.000Z';
  const updatedAt = raw?.updatedAt ? String(raw.updatedAt) : createdAt;

  const canonicalRole = String(
    raw?.role ||
      (isLevel1
        ? 'level_1_platform_super_admin'
        : resolvedLevel === 'level_2_client_super_admin'
        ? 'level_2_client_super_admin'
        : 'Accountant')
  );
  const canonicalAllowedModules =
    Array.isArray(raw?.allowedModules) && raw.allowedModules.length > 0
      ? raw.allowedModules.map(String)
      : isLevel1 || resolvedLevel === 'level_2_client_super_admin'
      ? ['all']
      : getDefaultModulesForRole(resolvedLevel, canonicalRole);

  return {
    id: String(raw?.id || `usr-${cleanUsername}`),
    uid: raw?.uid ? String(raw.uid) : null,
    username: String(raw?.username || cleanUsername).trim().toLowerCase(),
    name: String(raw?.name || raw?.username || cleanUsername).trim(),
    email: resolvedEmail,
    authEmail: raw?.authEmail ? normalizeEmailKey(raw.authEmail) : resolvedEmail,
    role: canonicalRole,
    permissionLevel: resolvedLevel,
    isSuperAdmin: isLevel1,
    clientId: isLevel1 ? null : (raw?.clientId ?? null),
    campusId: isLevel1 ? null : (raw?.campusId ?? null),
    campusName: raw?.campusName ? String(raw.campusName) : undefined,
    permittedCampusIds:
      Array.isArray(raw?.permittedCampusIds) && raw.permittedCampusIds.length > 0
        ? raw.permittedCampusIds.map(String)
        : isLevel1
        ? ['all']
        : raw?.campusId
        ? [String(raw.campusId)]
        : ['all'],
    delegatedSubCampusIds: Array.isArray(raw?.delegatedSubCampusIds)
      ? raw.delegatedSubCampusIds.map(String)
      : Array.isArray(raw?.delegatedCampusIds)
      ? raw.delegatedCampusIds.map(String)
      : [],
    allowedModules: canonicalAllowedModules,
    status:
      raw?.status === 'inactive' || raw?.status === 'suspended' ? raw.status : 'active',
    designation: raw?.designation ? String(raw.designation) : undefined,
    departmentalRole: raw?.departmentalRole ? String(raw.departmentalRole) : undefined,
    readOnly: Boolean(raw?.readOnly || isUserReadOnlyRole({ role: canonicalRole, permissionLevel: resolvedLevel })),
    syncedToCloud: true,
    createdAt,
    updatedAt,
  };
}

/**
 * Produces a strictly deterministic, deduplicated, canonically ordered Global User list
 * so every browser renders the exact same users from Cloud Firestore without stale local leaks.
 */
export function normalizeAndDeduplicateGlobalUsers(
  rawUsers: any[],
  activeProfile?: any
): GlobalUserRecord[] {
  const candidates: GlobalUserRecord[] = [];
  for (const item of rawUsers || []) {
    if (!item || typeof item !== 'object') continue;
    if (isLegacyPlaceholderAdmin(item)) continue;
    if (!item.id && !item.username && !item.email) continue;
    candidates.push(toCanonicalGlobalUser(item));
  }

  if (activeProfile && (activeProfile.id || activeProfile.email) && !isLegacyPlaceholderAdmin(activeProfile)) {
    const pEmail = normalizeEmailKey(activeProfile.email);
    const pUser = normalizeUsernameKey(activeProfile.username || '');
    const pId = String(activeProfile.id || '');
    const alreadyPresent = candidates.some(
      (c) =>
        (pId && c.id === pId) ||
        (pEmail && normalizeEmailKey(c.email) === pEmail) ||
        (pUser && normalizeUsernameKey(c.username) === pUser)
    );
    if (!alreadyPresent) {
      candidates.push(toCanonicalGlobalUser(activeProfile));
    }
  }

  // Sort deterministically before deduplicating so newest authoritative doc always wins on every browser
  candidates.sort((a, b) => {
    const updDiff = parseIsoMs(b.updatedAt) - parseIsoMs(a.updatedAt);
    if (updDiff !== 0) return updDiff;
    const ownerBiasA = a.id === 'user-platform-owner' ? 0 : 1;
    const ownerBiasB = b.id === 'user-platform-owner' ? 0 : 1;
    if (ownerBiasA !== ownerBiasB) return ownerBiasA - ownerBiasB;
    const uidBiasA = a.uid ? 0 : 1;
    const uidBiasB = b.uid ? 0 : 1;
    if (uidBiasA !== uidBiasB) return uidBiasA - uidBiasB;
    return a.id.localeCompare(b.id);
  });

  const seenIds = new Set<string>();
  const seenEmails = new Set<string>();
  const seenUsernames = new Set<string>();
  const deduped: GlobalUserRecord[] = [];

  for (const u of candidates) {
    const idKey = u.id.trim();
    const emailKey = normalizeEmailKey(u.email);
    const unameKey = normalizeUsernameKey(u.username);

    if (idKey && seenIds.has(idKey)) continue;
    if (emailKey && seenEmails.has(emailKey)) continue;
    if (unameKey && seenUsernames.has(unameKey)) continue;

    if (idKey) seenIds.add(idKey);
    if (emailKey) seenEmails.add(emailKey);
    if (unameKey) seenUsernames.add(unameKey);
    deduped.push(u);
  }

  // Deterministic final presentation order across all browsers
  deduped.sort((a, b) => {
    const isAdminA = a.isSuperAdmin || a.permissionLevel === 'level_1_platform_super_admin' ? 0 : 1;
    const isAdminB = b.isSuperAdmin || b.permissionLevel === 'level_1_platform_super_admin' ? 0 : 1;
    if (isAdminA !== isAdminB) return isAdminA - isAdminB;
    const crtDiff = parseIsoMs(a.createdAt) - parseIsoMs(b.createdAt);
    if (crtDiff !== 0) return crtDiff;
    const nameDiff = a.username.localeCompare(b.username);
    if (nameDiff !== 0) return nameDiff;
    return a.id.localeCompare(b.id);
  });

  return deduped;
}

function sanitizeFirestorePayload<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

/**
 * Provisions or updates a user in Firebase Authentication (via secondary isolated Auth app so the
 * current administrator's session is never interrupted) AND persists the authoritative profile to
 * Firestore `global_users`, `login_directory`, and `memberships`.
 */
export async function provisionGlobalUserAccount(
  input: ProvisionGlobalUserInput
): Promise<ProvisionGlobalUserResult> {
  const cleanUsername = (input.username || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!cleanUsername) {
    throw new Error('Username is required to provision a global user account.');
  }

  const cleanName = (input.name || cleanUsername).trim();
  const cleanEmail = (input.email || `${cleanUsername}@institution.edu.pk`).trim().toLowerCase();
  const cleanPassword = (input.password || '').trim();
  const now = new Date().toISOString();

  const resolvedLevel = normalizePermissionLevel(input.permissionLevel, input.role, input.isSuperAdmin);
  const isLevel1 = resolvedLevel === 'level_1_platform_super_admin' || Boolean(input.isSuperAdmin);
  const resolvedRole = isLevel1
    ? 'level_1_platform_super_admin'
    : input.role || (resolvedLevel === 'level_2_client_super_admin' ? 'level_2_client_super_admin' : 'Accountant');

  const safeUsernameKey = normalizeUsernameKey(cleanUsername) || 'user';
  let existingUser: GlobalUserRecord | null = null;
  if (auth.currentUser) {
    if (input.id) {
      try {
        const directSnap = await getDoc(doc(db, 'global_users', input.id));
        if (directSnap.exists()) {
          existingUser = { ...(directSnap.data() as GlobalUserRecord), id: directSnap.id };
        }
      } catch {}
    }
    if (!existingUser) {
      const lookupEmail = normalizeEmailKey(input.previousEmail) || cleanEmail;
      existingUser = await findGlobalUserInCloudByEmailOrUid(
        lookupEmail,
        input.uid || undefined,
        input.id
      ).catch(() => null);
    }
    if (!existingUser) {
      const lookupPrevUsername = normalizeUsernameKey(input.previousUsername || cleanUsername);
      const dirMatch = await lookupLoginDirectoryByUsername(lookupPrevUsername).catch(() => null);
      if (dirMatch?.userId) {
        try {
          const existingSnap = await getDoc(doc(db, 'global_users', dirMatch.userId));
          if (existingSnap.exists()) {
            existingUser = { ...(existingSnap.data() as GlobalUserRecord), id: existingSnap.id };
          }
        } catch {}
      }
    }
  }

  const userId =
    input.id ||
    existingUser?.id ||
    `usr-${safeUsernameKey}`;

  const previousUsername = (input.previousUsername || existingUser?.username || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
  const previousEmail = normalizeEmailKey(input.previousEmail || existingUser?.email);
  const previousAuthEmail = normalizeEmailKey(
    input.authEmail || existingUser?.authEmail || previousEmail
  );
  const previousUid = input.uid || existingUser?.uid || null;

  let resolvedUid: string | null = previousUid;
  let resolvedAuthEmail: string = previousAuthEmail || cleanEmail;
  let authProvisioned = false;
  let authErrorCode: string | undefined;
  let warning: string | undefined;

  const isUpdateOperation = Boolean(existingUser || input.id || previousUid);

  // 1. Provision or update Firebase Authentication credentials when password or identity fields change
  if (cleanPassword || (isUpdateOperation && cleanEmail !== previousAuthEmail)) {
    if (cleanPassword && cleanPassword.length < 6) {
      authErrorCode = 'auth/weak-password';
      warning = 'Password must be at least 6 characters for Firebase Authentication login.';
    } else {
      // 1A. Try trusted server Admin SDK first (updates email, password, and displayName in-place when cert is present)
      let serverDone = false;
      try {
        const authHeaders = await getAuthBearerHeaders();
        const res = await fetch('/api/platform/provision-user', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            email: cleanEmail,
            previousEmail: previousAuthEmail || previousEmail || undefined,
            uid: resolvedUid || undefined,
            password: cleanPassword || undefined,
            displayName: cleanName,
            userId,
          }),
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data?.status === 'success' && data?.uid) {
            resolvedUid = data.uid;
            resolvedAuthEmail = normalizeEmailKey(data.email || cleanEmail);
            authProvisioned = true;
            serverDone = true;
          }
        }
      } catch {}

      // 1B. Client delegation fallback when server Admin SDK is in client_delegation mode
      if (!serverDone) {
        const currentSignedInUid = auth.currentUser?.uid || '';
        const currentSignedInEmail = normalizeEmailKey(auth.currentUser?.email);
        const isEditingSelf = Boolean(
          auth.currentUser &&
            ((resolvedUid && currentSignedInUid === resolvedUid) ||
              (previousAuthEmail && currentSignedInEmail === previousAuthEmail) ||
              (cleanEmail && currentSignedInEmail === cleanEmail))
        );

        let selfHandled = false;
        if (isEditingSelf && auth.currentUser) {
          try {
            await updateProfile(auth.currentUser, { displayName: cleanName }).catch(() => {});
            if (cleanPassword) {
              await updatePassword(auth.currentUser, cleanPassword);
              authProvisioned = true;
            }
            resolvedUid = auth.currentUser.uid;
            resolvedAuthEmail = currentSignedInEmail || resolvedAuthEmail;
            selfHandled = true;
          } catch (selfErr: any) {
            const selfCode = String(selfErr?.code || '');
            if (selfCode !== 'auth/requires-recent-login') {
              authErrorCode = selfCode || undefined;
              warning = selfErr?.message || 'Could not update active account credentials.';
            }
          }
        }

        if (!selfHandled && cleanPassword) {
          const secondaryAuth = getProvisioningAuth();
          await signOut(secondaryAuth).catch(() => {});
          try {
            const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, cleanPassword);
            resolvedUid = cred.user.uid;
            resolvedAuthEmail = cleanEmail;
            authProvisioned = true;
            try {
              await updateProfile(cred.user, { displayName: cleanName });
            } catch {}
          } catch (authErr: any) {
            const code = String(authErr?.code || '');
            authErrorCode = code || undefined;
            if (code === 'auth/email-already-in-use') {
              try {
                const existingCred = await signInWithEmailAndPassword(secondaryAuth, cleanEmail, cleanPassword);
                resolvedUid = existingCred.user.uid;
                resolvedAuthEmail = cleanEmail;
                authProvisioned = true;
                authErrorCode = undefined;
              } catch (signErr: any) {
                if (isUpdateOperation) {
                  // Admin changed password/email in client-only Firebase Auth mode: rotate to clean RFC subaddress credential
                  try {
                    const rotatedAuthEmail = buildRotatedAuthEmail(cleanEmail);
                    const rotatedCred = await createUserWithEmailAndPassword(
                      secondaryAuth,
                      rotatedAuthEmail,
                      cleanPassword
                    );
                    resolvedUid = rotatedCred.user.uid;
                    resolvedAuthEmail = rotatedAuthEmail;
                    authProvisioned = true;
                    authErrorCode = undefined;
                    warning = undefined;
                    try {
                      await updateProfile(rotatedCred.user, { displayName: cleanName });
                    } catch {}
                  } catch (rotErr: any) {
                    authErrorCode = String(rotErr?.code || signErr?.code || 'auth/email-already-in-use');
                    warning =
                      rotErr?.message ||
                      'Could not rotate Firebase Authentication credentials for this email address.';
                  }
                } else {
                  authErrorCode = String(signErr?.code || 'auth/email-already-in-use');
                  warning =
                    'This email already exists in Firebase Authentication with a different password. Use the original password or choose another email.';
                }
              }
            } else if (code === 'auth/operation-not-allowed') {
              warning =
                'Email/Password sign-in is not enabled in Firebase Authentication. Enable the Email/Password provider in Firebase Console.';
            } else if (code === 'auth/weak-password') {
              warning = 'Password rejected by Firebase Authentication. Use at least 6 characters.';
            } else if (code === 'auth/invalid-email') {
              warning = 'Invalid email address format for Firebase Authentication.';
            } else if (code === 'auth/network-request-failed') {
              warning = 'Network error while provisioning Firebase Authentication credentials.';
            } else {
              warning = authErr?.message || 'Firebase Auth provisioning returned an advisory notice.';
            }
          } finally {
            await signOut(secondaryAuth).catch(() => {});
          }
        } else if (!selfHandled && !cleanPassword) {
          // Email changed without entering a new password in client-fallback mode:
          // preserve the live Firebase Auth sign-in email (`resolvedAuthEmail`) and map the new email in `login_directory`.
          resolvedAuthEmail = previousAuthEmail || previousEmail || cleanEmail;
        }
      }
    }
  } else if (auth.currentUser && resolvedUid && auth.currentUser.uid === resolvedUid) {
    resolvedAuthEmail = normalizeEmailKey(auth.currentUser.email) || resolvedAuthEmail;
  }

  const resolvedModules =
    input.allowedModules && input.allowedModules.length > 0
      ? input.allowedModules.map(String)
      : isLevel1 || resolvedLevel === 'level_2_client_super_admin'
      ? ['all']
      : getDefaultModulesForRole(resolvedLevel, resolvedRole);

  const resolvedReadOnly =
    input.readOnly !== undefined
      ? Boolean(input.readOnly)
      : isUserReadOnlyRole({ role: resolvedRole, permissionLevel: resolvedLevel });

  const userRecord: GlobalUserRecord = {
    id: userId,
    uid: resolvedUid,
    username: cleanUsername,
    name: cleanName,
    email: cleanEmail,
    authEmail: resolvedAuthEmail || cleanEmail,
    role: resolvedRole,
    permissionLevel: resolvedLevel,
    isSuperAdmin: isLevel1,
    clientId: isLevel1 ? null : (input.clientId ?? null),
    campusId: isLevel1 ? null : (input.campusId ?? null),
    campusName: input.campusName || (isLevel1 ? 'All Campuses (Central Platform)' : undefined),
    permittedCampusIds:
      input.permittedCampusIds && input.permittedCampusIds.length > 0
        ? input.permittedCampusIds
        : isLevel1
        ? ['all']
        : input.campusId
        ? [input.campusId]
        : ['all'],
    delegatedSubCampusIds: input.delegatedSubCampusIds || [],
    allowedModules: resolvedModules,
    status: input.status || 'active',
    designation: input.designation || resolvedRole,
    departmentalRole: input.departmentalRole,
    readOnly: resolvedReadOnly,
    syncedToCloud: true,
    createdAt: existingUser?.createdAt || now,
    updatedAt: now,
  };

  // Prevent writing an un-loggable phantom user when creating a brand-new password-based account fails Firebase Auth
  if (cleanPassword && !authProvisioned && (!resolvedUid || !isUpdateOperation)) {
    return {
      userRecord: {
        ...userRecord,
        syncedToCloud: false,
      },
      uid: resolvedUid,
      authProvisioned: false,
      authErrorCode,
      warning:
        warning ||
        'Firebase Authentication credentials could not be provisioned. User account was not activated for login.',
    };
  }

  // 2. Write to Firestore `global_users/{userId}`
  if (auth.currentUser) {
    const globalUserPath = `global_users/${userId}`;
    try {
      await setDoc(
        doc(db, 'global_users', userId),
        sanitizeFirestorePayload({
          ...userRecord,
          updatedByUid: auth.currentUser.uid,
          updatedByEmail: auth.currentUser.email || null,
        }),
        { merge: true }
      );
    } catch (err: any) {
      if (err?.code === 'permission-denied' || String(err?.message).includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.WRITE, globalUserPath);
      }
      throw err;
    }

    // 3. Write username -> authEmail/email mapping AND email -> authEmail mapping to `login_directory`
    const dirKey = normalizeUsernameKey(cleanUsername);
    const sanitizedCleanUsername = cleanUsername.replace(/\//g, '_');
    const emailDirKey = `email_${normalizeUsernameKey(cleanEmail)}`;
    const loginDirKeys = Array.from(new Set([dirKey, sanitizedCleanUsername, emailDirKey].filter(Boolean)));
    for (const key of loginDirKeys) {
      const loginDirPath = `login_directory/${key}`;
      try {
        await setDoc(
          doc(db, 'login_directory', key),
          sanitizeFirestorePayload({
            username: cleanUsername,
            email: cleanEmail,
            authEmail: userRecord.authEmail || cleanEmail,
            userId,
            uid: resolvedUid,
            status: userRecord.status,
            updatedAt: now,
          }),
          { merge: true }
        );
      } catch (err: any) {
        if (err?.code === 'permission-denied' || String(err?.message).includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.WRITE, loginDirPath);
        }
      }
    }

    // Clean up stale login_directory keys if username or email changed
    const staleKeys = new Set<string>();
    if (previousUsername && previousUsername !== cleanUsername) {
      staleKeys.add(normalizeUsernameKey(previousUsername));
      staleKeys.add(previousUsername.replace(/\//g, '_'));
    }
    if (previousEmail && previousEmail !== cleanEmail) {
      staleKeys.add(`email_${normalizeUsernameKey(previousEmail)}`);
    }
    for (const staleKey of staleKeys) {
      if (staleKey && !loginDirKeys.includes(staleKey)) {
        await deleteDoc(doc(db, 'login_directory', staleKey)).catch(() => {});
      }
    }

    // 4. Write authoritative `memberships/{uid}` and supersede old UID if credentials rotated
    if (previousUid && resolvedUid && previousUid !== resolvedUid) {
      await setDoc(
        doc(db, 'memberships', previousUid),
        {
          status: 'superseded',
          supersededByUid: resolvedUid,
          updatedAt: now,
        },
        { merge: true }
      ).catch(() => {});
    }

    if (resolvedUid) {
      const membershipPath = `memberships/${resolvedUid}`;
      try {
        await setDoc(
          doc(db, 'memberships', resolvedUid),
          sanitizeFirestorePayload({
            userId,
            name: cleanName,
            username: cleanUsername,
            email: cleanEmail,
            authEmail: userRecord.authEmail || cleanEmail,
            permissionLevel: resolvedLevel,
            role: resolvedRole,
            clientId: userRecord.clientId,
            campusId: userRecord.campusId,
            permittedCampusIds: userRecord.permittedCampusIds,
            delegatedCampusIds:
              userRecord.delegatedSubCampusIds.length > 0
                ? userRecord.delegatedSubCampusIds
                : userRecord.permittedCampusIds,
            allowedModules: userRecord.allowedModules,
            status: userRecord.status,
            designation: userRecord.designation,
            departmentalRole: userRecord.departmentalRole,
            readOnly: userRecord.readOnly,
            isPlatformAdmin: isLevel1,
            createdAt: existingUser?.createdAt || now,
            updatedAt: now,
          }),
          { merge: true }
        );
      } catch (err: any) {
        if (err?.code === 'permission-denied' || String(err?.message).includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.WRITE, membershipPath);
        }
      }
    }

    // 4B. Keep Platform Owner registry synced if editing the Level 1 owner
    if (isLevel1 && resolvedUid) {
      await setDoc(
        doc(db, 'system_state', 'platform_owner_registry'),
        {
          isInitialized: true,
          ownerUid: resolvedUid,
          ownerEmail: cleanEmail,
          updatedAt: now,
        },
        { merge: true }
      ).catch(() => {});
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem('aplus_owner_email_local', cleanEmail);
      }
    }

    // 5. Mirror into tenant-scoped organization users collection if clientId is assigned
    if (userRecord.clientId) {
      const tenantUserPath = `organizations/${userRecord.clientId}/users/${userId}`;
      try {
        await setDoc(
          doc(db, 'organizations', userRecord.clientId, 'users', userId),
          sanitizeFirestorePayload(userRecord),
          { merge: true }
        );
      } catch (err: any) {
        if (err?.code === 'permission-denied' || String(err?.message).includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.WRITE, tenantUserPath);
        }
      }
    }
  }

  // Synchronously persist user record into localStorage cache so local session & username resolution stay aligned
  syncUserRecordToLocalStorageCache(userRecord);

  // Notify in-tab listeners immediately
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('aplus-global-users-updated'));
  }

  return {
    userRecord,
    uid: resolvedUid,
    authProvisioned,
    authErrorCode,
    warning,
  };
}

/**
 * Resolves a username from Firestore `login_directory/{username}` for cross-device credential login.
 */
export async function lookupLoginDirectoryByUsername(
  username: string
): Promise<{ email: string; authEmail?: string; userId?: string; status?: string } | null> {
  const rawClean = (username || '').trim().toLowerCase().replace(/\s+/g, '');
  const dirKey = normalizeUsernameKey(username);
  if (!dirKey) return null;

  const keysToTry = Array.from(new Set([dirKey, rawClean].filter(Boolean)));
  for (const key of keysToTry) {
    try {
      const snap = await getDoc(doc(db, 'login_directory', key));
      if (snap.exists()) {
        const data = snap.data();
        if (data?.authEmail || data?.email) {
          return {
            email: String(data.email || data.authEmail).trim().toLowerCase(),
            authEmail: String(data.authEmail || data.email).trim().toLowerCase(),
            userId: data.userId ? String(data.userId) : undefined,
            status: data.status ? String(data.status) : undefined,
          };
        }
      }
    } catch (err: any) {
      if (err?.code === 'permission-denied') {
        console.warn('Login directory lookup denied for username:', key);
      }
    }
  }
  return null;
}

/**
 * Resolves an updated email address to its backing Firebase Auth email via `login_directory/email_{key}`.
 */
export async function lookupLoginDirectoryByEmail(
  email: string
): Promise<{ email: string; authEmail?: string; userId?: string; status?: string } | null> {
  const cleanEmail = normalizeEmailKey(email);
  if (!cleanEmail || !cleanEmail.includes('@')) return null;
  const emailDirKey = `email_${normalizeUsernameKey(cleanEmail)}`;
  try {
    const snap = await getDoc(doc(db, 'login_directory', emailDirKey));
    if (snap.exists()) {
      const data = snap.data();
      if (data?.authEmail || data?.email) {
        return {
          email: String(data.email || cleanEmail).trim().toLowerCase(),
          authEmail: String(data.authEmail || data.email || cleanEmail).trim().toLowerCase(),
          userId: data.userId ? String(data.userId) : undefined,
          status: data.status ? String(data.status) : undefined,
        };
      }
    }
  } catch (err: any) {
    if (err?.code === 'permission-denied') {
      console.warn('Login directory email lookup denied:', emailDirKey);
    }
  }
  return null;
}

const reconciledDirectoryKeys = new Set<string>();

/**
 * Ensures all loaded GlobalUserRecords have an up-to-date `login_directory/{usernameKey}` and email-keyed document
 * so every global user can sign in cleanly by username or updated email across devices and browsers.
 */
export async function reconcileGlobalUsersLoginDirectory(
  users: GlobalUserRecord[]
): Promise<void> {
  if (!auth.currentUser || !Array.isArray(users) || users.length === 0) return;
  const now = new Date().toISOString();

  for (const u of users) {
    if (!u || !u.username || !u.email) continue;
    const rawClean = u.username.trim().toLowerCase().replace(/\s+/g, '');
    const dirKey = normalizeUsernameKey(u.username);
    const emailDirKey = `email_${normalizeUsernameKey(u.email)}`;
    if (!dirKey) continue;
    const keys = Array.from(new Set([dirKey, rawClean, emailDirKey].filter(Boolean)));
    const effectiveAuthEmail = normalizeEmailKey(u.authEmail || u.email);
    const cacheSignature = `${keys.join(',')}|${normalizeEmailKey(u.email)}|${effectiveAuthEmail}|${u.status || 'active'}|${u.uid || ''}`;
    if (reconciledDirectoryKeys.has(cacheSignature)) continue;

    reconciledDirectoryKeys.add(cacheSignature);
    for (const key of keys) {
      try {
        await setDoc(
          doc(db, 'login_directory', key),
          sanitizeFirestorePayload({
            username: rawClean || dirKey,
            email: normalizeEmailKey(u.email),
            authEmail: effectiveAuthEmail,
            userId: u.id,
            uid: u.uid || null,
            status: u.status || 'active',
            updatedAt: now,
          }),
          { merge: true }
        );
      } catch {}
    }
  }
}

/**
 * Updates a Global User's login status (`active` vs `suspended`/`inactive`) atomically across
 * `global_users`, `login_directory`, `memberships`, and tenant `organizations/{clientId}/users`.
 */
export async function setGlobalUserStatusInCloud(
  user: Pick<GlobalUserRecord, 'id' | 'uid' | 'username' | 'email' | 'clientId'> & { authEmail?: string },
  status: 'active' | 'suspended' | 'inactive'
): Promise<void> {
  if (!user?.id || !auth.currentUser) return;
  const now = new Date().toISOString();

  try {
    await setDoc(
      doc(db, 'global_users', user.id),
      { status, updatedAt: now },
      { merge: true }
    );
  } catch (err: any) {
    if (err?.code === 'permission-denied' || String(err?.message).includes('Missing or insufficient permissions')) {
      handleFirestoreError(err, OperationType.UPDATE, `global_users/${user.id}`);
    }
    throw err;
  }

  const keysToUpdate: string[] = [];
  if (user.username) {
    const dirKey = normalizeUsernameKey(user.username);
    if (dirKey) keysToUpdate.push(dirKey);
  }
  if (user.email) {
    keysToUpdate.push(`email_${normalizeUsernameKey(user.email)}`);
  }
  for (const key of keysToUpdate) {
    await setDoc(
      doc(db, 'login_directory', key),
      {
        ...(user.username ? { username: user.username.trim().toLowerCase() } : {}),
        ...(user.email ? { email: normalizeEmailKey(user.email) } : {}),
        ...(user.authEmail || user.email ? { authEmail: normalizeEmailKey(user.authEmail || user.email) } : {}),
        userId: user.id,
        uid: user.uid || null,
        status,
        updatedAt: now,
      },
      { merge: true }
    ).catch(() => {});
  }

  if (user.uid) {
    await setDoc(
      doc(db, 'memberships', user.uid),
      { status, updatedAt: now },
      { merge: true }
    ).catch(() => {});
  }

  if (user.clientId) {
    await setDoc(
      doc(db, 'organizations', user.clientId, 'users', user.id),
      { status, updatedAt: now },
      { merge: true }
    ).catch(() => {});
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('aplus-global-users-updated'));
  }
}

/**
 * Finds an authoritative GlobalUserRecord in Firestore by userIdHint, uid, email, or authEmail.
 */
export async function findGlobalUserInCloudByEmailOrUid(
  email: string,
  uid?: string,
  userIdHint?: string
): Promise<GlobalUserRecord | null> {
  if (!auth.currentUser) return null;
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail && !uid && !userIdHint) return null;

  try {
    if (userIdHint) {
      const directSnap = await getDoc(doc(db, 'global_users', String(userIdHint)));
      if (directSnap.exists()) {
        return { ...(directSnap.data() as GlobalUserRecord), id: directSnap.id };
      }
    }
    if (uid) {
      const qUid = query(collection(db, 'global_users'), where('uid', '==', uid));
      const snapUid = await getDocs(qUid);
      if (!snapUid.empty) {
        const d = snapUid.docs[0];
        return { ...(d.data() as GlobalUserRecord), id: d.id };
      }
    }
    if (cleanEmail) {
      const q = query(collection(db, 'global_users'), where('email', '==', cleanEmail));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const d = snap.docs[0];
        return { ...(d.data() as GlobalUserRecord), id: d.id };
      }
      const qAuth = query(collection(db, 'global_users'), where('authEmail', '==', cleanEmail));
      const snapAuth = await getDocs(qAuth);
      if (!snapAuth.empty) {
        const d = snapAuth.docs[0];
        return { ...(d.data() as GlobalUserRecord), id: d.id };
      }
    }
    if (cleanEmail && cleanEmail.includes('@')) {
      const dirEmailMatch = await lookupLoginDirectoryByEmail(cleanEmail).catch(() => null);
      if (dirEmailMatch?.userId) {
        const dirUserSnap = await getDoc(doc(db, 'global_users', dirEmailMatch.userId));
        if (dirUserSnap.exists()) {
          return { ...(dirUserSnap.data() as GlobalUserRecord), id: dirUserSnap.id };
        }
      }
      const localPart = cleanEmail.split('@')[0];
      const dirMatch = await lookupLoginDirectoryByUsername(localPart).catch(() => null);
      if (
        dirMatch?.userId &&
        (normalizeEmailKey(dirMatch.email) === cleanEmail || normalizeEmailKey(dirMatch.authEmail) === cleanEmail)
      ) {
        const dirUserSnap = await getDoc(doc(db, 'global_users', dirMatch.userId));
        if (dirUserSnap.exists()) {
          return { ...(dirUserSnap.data() as GlobalUserRecord), id: dirUserSnap.id };
        }
      }
    }
    // Case-insensitive directory scan fallback
    const allSnap = await getDocs(collection(db, 'global_users'));
    for (const d of allSnap.docs) {
      const data = d.data() as GlobalUserRecord;
      const docEmail = normalizeEmailKey(data?.email);
      const docAuthEmail = normalizeEmailKey(data?.authEmail);
      const docUid = data?.uid ? String(data.uid) : '';
      if (
        (userIdHint && d.id === String(userIdHint)) ||
        (uid && docUid === uid) ||
        (cleanEmail && (docEmail === cleanEmail || docAuthEmail === cleanEmail))
      ) {
        return { ...data, id: d.id };
      }
    }
  } catch (err: any) {
    if (err?.code === 'permission-denied' || String(err?.message).includes('Missing or insufficient permissions')) {
      handleFirestoreError(err, OperationType.LIST, 'global_users');
    }
  }
  return null;
}

export interface GlobalUserQueryScope {
  clientId?: string | null;
  isPlatformSuperAdmin?: boolean;
  uid?: string | null;
}

function buildGlobalUsersQuery(scope?: GlobalUserQueryScope) {
  const colRef = collection(db, 'global_users');
  if (!scope || scope.isPlatformSuperAdmin) {
    return colRef;
  }
  const cleanClientId = scope.clientId ? String(scope.clientId).trim() : '';
  if (cleanClientId) {
    return query(colRef, where('clientId', '==', cleanClientId));
  }
  const cleanUid = scope.uid ? String(scope.uid).trim() : (auth.currentUser?.uid || '');
  if (cleanUid) {
    return query(colRef, where('uid', '==', cleanUid));
  }
  return null;
}

/**
 * Fetches globally synced user accounts from Firestore `global_users`,
 * scoped by tenant/uid for non-Platform-Super-Admin roles so rules are satisfied.
 */
export async function fetchGlobalUsersFromCloud(
  scope?: GlobalUserQueryScope
): Promise<GlobalUserRecord[]> {
  if (!auth.currentUser) return [];
  const targetQuery = buildGlobalUsersQuery(scope);
  if (!targetQuery) return [];
  try {
    const snap = await getDocs(targetQuery);
    const raw = snap.docs.map((d) => ({
      ...(d.data() as GlobalUserRecord),
      id: d.id,
      syncedToCloud: true,
    }));
    return normalizeAndDeduplicateGlobalUsers(raw);
  } catch (err: any) {
    if (err?.code === 'permission-denied' || String(err?.message).includes('Missing or insufficient permissions')) {
      console.warn('[GlobalUsers] Directory read skipped by security rules for current role.');
      return [];
    }
    return [];
  }
}

/**
 * Real-time Firestore listener for `global_users`, scoped to tenant/uid for non-super users.
 */
export function subscribeToGlobalUsersFromCloud(
  onUpdate: (users: GlobalUserRecord[]) => void,
  scope?: GlobalUserQueryScope
): Unsubscribe {
  let disposed = false;
  let unsubSnapshot: Unsubscribe | null = null;

  const detachSnapshot = () => {
    if (unsubSnapshot) {
      try {
        unsubSnapshot();
      } catch {}
      unsubSnapshot = null;
    }
  };

  const attachSnapshot = () => {
    if (disposed || unsubSnapshot || !auth.currentUser) return;
    const targetQuery = buildGlobalUsersQuery(scope);
    if (!targetQuery) return;
    unsubSnapshot = onSnapshot(
      targetQuery,
      (snap) => {
        if (disposed) return;
        const list = snap.docs.map((d) => ({
          ...(d.data() as GlobalUserRecord),
          id: d.id,
          syncedToCloud: true,
        }));
        onUpdate(normalizeAndDeduplicateGlobalUsers(list));
      },
      (err) => {
        if (disposed || !auth.currentUser) {
          detachSnapshot();
          return;
        }
        if (
          err?.code === 'permission-denied' ||
          String(err?.message).includes('Missing or insufficient permissions')
        ) {
          console.warn('[GlobalUsers] Live directory subscription skipped by security rules for current role.');
          detachSnapshot();
        }
      }
    );
  };

  if (auth.currentUser) {
    attachSnapshot();
  }

  let unsubAuth: Unsubscribe | null = null;
  try {
    unsubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      if (disposed) return;
      if (firebaseUser) {
        attachSnapshot();
      } else {
        detachSnapshot();
      }
    });
  } catch {}

  return () => {
    disposed = true;
    if (unsubAuth) {
      try {
        unsubAuth();
      } catch {}
      unsubAuth = null;
    }
    detachSnapshot();
  };
}

/**
 * Permanently removes a user account from Firestore global directory, login lookup directory,
 * memberships, and tenant-scoped subcollection.
 */
export async function deleteGlobalUserFromCloud(user: {
  id: string;
  uid?: string | null;
  username?: string;
  clientId?: string | null;
}): Promise<void> {
  if (!user?.id) return;
  let targetUid = user.uid || null;

  if (auth.currentUser) {
    // Check Firestore doc first to ensure we capture uid if missing from UI state
    try {
      const existingSnap = await getDoc(doc(db, 'global_users', user.id));
      if (existingSnap.exists()) {
        const data = existingSnap.data();
        if (!targetUid && data?.uid) {
          targetUid = String(data.uid);
        }
      }
    } catch {}

    // 1. Delete from global_users
    try {
      await deleteDoc(doc(db, 'global_users', user.id));
    } catch (err: any) {
      if (err?.code === 'permission-denied' || String(err?.message).includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.DELETE, `global_users/${user.id}`);
      }
      throw err;
    }

    // 2. Delete from login_directory
    if (user.username) {
      const dirKey = normalizeUsernameKey(user.username);
      if (dirKey) {
        try {
          await deleteDoc(doc(db, 'login_directory', dirKey));
        } catch (err: any) {
          if (err?.code === 'permission-denied' || String(err?.message).includes('Missing or insufficient permissions')) {
            handleFirestoreError(err, OperationType.DELETE, `login_directory/${dirKey}`);
          }
        }
      }
    }

    // 3. Delete membership doc if UID known
    if (targetUid) {
      try {
        await deleteDoc(doc(db, 'memberships', targetUid));
      } catch (err: any) {
        if (err?.code === 'permission-denied' || String(err?.message).includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.DELETE, `memberships/${targetUid}`);
        }
      }

      // Optional server-side Firebase Auth deletion when Admin SDK is available
      try {
        const authHeaders = await getAuthBearerHeaders();
        await fetch(`/api/platform/users/${encodeURIComponent(targetUid)}`, {
          method: 'DELETE',
          headers: authHeaders,
        });
      } catch {}
    }

    // 4. Delete tenant-scoped copy
    if (user.clientId) {
      try {
        await deleteDoc(doc(db, 'organizations', user.clientId, 'users', user.id));
      } catch {}
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('aplus-global-users-updated'));
  }
}
