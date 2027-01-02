import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail,
  getMultiFactorResolver,
  multiFactor,
  TotpMultiFactorGenerator,
  type MultiFactorResolver,
  type TotpSecret,
  type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  lookupLoginDirectoryByUsername,
  lookupLoginDirectoryByEmail,
  findGlobalUserInCloudByEmailOrUid,
  provisionGlobalUserAccount,
  normalizeUsernameKey,
  syncUserRecordToLocalStorageCache,
} from './globalUserSyncService';
import { getDefaultModulesForRole, isUserReadOnlyRole } from './rolePresets';

export interface AuthResolutionState {
  resolved: boolean;
  resolving: boolean;
  profile: any;
}

let verifiedProfile: any = null;
let authListenerAttached = false;
let authResolvedOnce = false;
let authResolving = false;
let interactiveAuthInProgress = false;
const pendingRestoreByUid = new Map<string, Promise<any>>();
const authStateSubscribers = new Set<(state: AuthResolutionState) => void>();

export class MfaRequiredError extends Error {
  code = 'auth/multi-factor-auth-required';
  resolver: MultiFactorResolver;
  identifier: string;
  constructor(resolver: MultiFactorResolver, identifier: string) {
    super('Enter the 6-digit verification code from your authenticator app to complete sign-in.');
    this.name = 'MfaRequiredError';
    this.resolver = resolver;
    this.identifier = identifier;
  }
}

async function checkServerLoginLockout(identifier: string): Promise<{
  locked: boolean;
  retryAfterSeconds: number;
  delayMs: number;
}> {
  if (typeof fetch !== 'function') {
    return { locked: false, retryAfterSeconds: 0, delayMs: 0 };
  }
  try {
    const res = await fetch('/api/auth/login-guard/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AccordLedger' },
      credentials: 'include',
      body: JSON.stringify({ identifier }),
    });
    if (!res.ok) return { locked: false, retryAfterSeconds: 0, delayMs: 0 };
    const data = await res.json().catch(() => ({}));
    return {
      locked: Boolean(data.locked),
      retryAfterSeconds: Number(data.retryAfterSeconds) || 0,
      delayMs: Number(data.delayMs) || 0,
    };
  } catch {
    return { locked: false, retryAfterSeconds: 0, delayMs: 0 };
  }
}

async function recordServerLoginFailure(identifier: string): Promise<{
  locked: boolean;
  retryAfterSeconds: number;
}> {
  if (typeof fetch !== 'function') {
    return { locked: false, retryAfterSeconds: 0 };
  }
  try {
    const res = await fetch('/api/auth/login-guard/record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AccordLedger' },
      credentials: 'include',
      body: JSON.stringify({ identifier }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      locked: res.status === 429 || Boolean(data.locked),
      retryAfterSeconds: Number(data.retryAfterSeconds) || 0,
    };
  } catch {
    return { locked: false, retryAfterSeconds: 0 };
  }
}

async function establishServerSessionCookie(user: User, identifier?: string): Promise<void> {
  if (typeof fetch !== 'function') return;
  try {
    const idToken = await user.getIdToken();
    await fetch('/api/auth/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        'X-Requested-With': 'AccordLedger',
      },
      credentials: 'include',
      body: JSON.stringify({ identifier }),
    });
  } catch {
    // Non-fatal in preview environments where cookies may be blocked; Bearer auth stays active
  }
}

export async function completeTotpSignIn(
  resolver: MultiFactorResolver,
  verificationCode: string,
  identifier?: string
) {
  const cleanCode = String(verificationCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error('Please enter a valid 6-digit code from your authenticator app.');
  }
  const totpHint = resolver.hints.find((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
  if (!totpHint) {
    throw new Error('No authenticator app factor is registered for this account.');
  }

  interactiveAuthInProgress = true;
  try {
    const assertion = TotpMultiFactorGenerator.assertionForSignIn(totpHint.uid, cleanCode);
    const credential = await resolver.resolveSignIn(assertion);
    await establishServerSessionCookie(credential.user, identifier);
    const profile = await restoreAccount(credential.user);
    authResolvedOnce = true;
    authResolving = false;
    if (latestProfileCallback) latestProfileCallback(profile);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('aplus-verified-login'));
    }
    notifyAuthStateSubscribers();
    return profile;
  } catch (err: any) {
    verifiedProfile = null;
    if (identifier) {
      await recordServerLoginFailure(identifier).catch(() => {});
    }
    throw new Error(mapFirebaseAuthErrorMessage(err));
  } finally {
    interactiveAuthInProgress = false;
  }
}

export async function startTotpEnrollment(): Promise<{ secret: TotpSecret; otpAuthUrl: string }> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to enable two-factor authentication.');
  const session = await multiFactor(user).getSession();
  const secret = await TotpMultiFactorGenerator.generateSecret(session);
  const otpAuthUrl = secret.generateQrCodeUrl(user.email || user.uid, 'Accord Ledger');
  return { secret, otpAuthUrl };
}

export async function finishTotpEnrollment(
  secret: TotpSecret,
  verificationCode: string,
  displayName: string = 'Authenticator App'
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to enable two-factor authentication.');
  const cleanCode = String(verificationCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error('Please enter a valid 6-digit verification code.');
  }
  const assertion = TotpMultiFactorGenerator.assertionForEnrollment(secret, cleanCode);
  await multiFactor(user).enroll(assertion, displayName);
}

export function getEnrolledMfaFactors() {
  const user = auth.currentUser;
  if (!user) return [];
  try {
    return multiFactor(user).enrolledFactors.map((f) => ({
      uid: f.uid,
      factorId: f.factorId,
      displayName: f.displayName || 'Authenticator App',
      enrollmentTime: f.enrollmentTime,
    }));
  } catch {
    return [];
  }
}

export function getVerifiedProfile() {
  return verifiedProfile;
}

export function getAuthResolutionState(): AuthResolutionState {
  return {
    resolved: authResolvedOnce,
    resolving: authResolving,
    profile: verifiedProfile,
  };
}

function notifyAuthStateSubscribers() {
  const snapshot: AuthResolutionState = {
    resolved: authResolvedOnce,
    resolving: authResolving,
    profile: verifiedProfile,
  };
  authStateSubscribers.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {}
  });
}

function normalizeResolvedPermissionLevel(level?: string, role?: string): string {
  const raw = String(level || '').trim();
  if (raw === 'level_2_client_admin') return 'level_2_client_super_admin';
  if (raw === 'level_3_sub_campus_admin') return 'level_4_sub_campus_admin';
  if (raw === 'level_5_departmental_user') return 'level_5_departmental_staff';
  if (raw) return raw;
  if (role === 'level_1_platform_super_admin' || role === 'admin' || role === 'super_admin') {
    return 'level_1_platform_super_admin';
  }
  if (role === 'level_2_client_super_admin') return 'level_2_client_super_admin';
  if (role === 'level_3_main_campus_admin') return 'level_3_main_campus_admin';
  if (role === 'level_3_sub_campus_admin' || role === 'level_4_sub_campus_admin' || role === 'campus_admin') {
    return 'level_4_sub_campus_admin';
  }
  return 'level_5_departmental_staff';
}

/**
 * Translates Firebase Auth error codes and institutional suspension errors into
 * clear, actionable user-facing messages.
 */
export function mapFirebaseAuthErrorMessage(err: any): string {
  const code = String(err?.code || '').trim();
  const rawMessage = String(err?.message || '').trim();
  const lowerMessage = rawMessage.toLowerCase();

  if (
    lowerMessage.includes('suspended') ||
    lowerMessage.includes('locked') ||
    lowerMessage.includes('removed or disabled') ||
    lowerMessage.includes('not active') ||
    lowerMessage.includes('not registered for institutional access')
  ) {
    return rawMessage;
  }

  switch (code) {
    case 'auth/user-disabled':
      return 'Account locked or disabled. Contact your administrator.';
    case 'auth/too-many-requests':
      return 'Account temporarily locked due to too many failed attempts. Try again later or reset your password.';
    case 'auth/operation-not-allowed':
      return 'Email/password sign-in is not enabled in Firebase Authentication. Contact your administrator.';
    case 'auth/network-request-failed':
      return 'Network error while contacting the authentication server. Check your connection and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing authentication.';
    case 'auth/invalid-verification-code':
      return 'Invalid 6-digit authenticator code. Please try again.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'Invalid email or password.';
    default:
      if (lowerMessage.includes('invalid-credential') || lowerMessage.includes('wrong-password') || lowerMessage.includes('user-not-found')) {
        return 'Invalid email or password.';
      }
      if (lowerMessage.includes('user-disabled')) {
        return 'Account locked or disabled. Contact your administrator.';
      }
      if (lowerMessage.includes('too-many-requests')) {
        return 'Account temporarily locked due to too many failed attempts. Try again later or reset your password.';
      }
      if (lowerMessage.includes('network-request-failed')) {
        return 'Network error while contacting the authentication server. Check your connection and try again.';
      }
      return rawMessage || 'Invalid email or password.';
  }
}

/**
 * Resolves usernames without '@' to institutional email conventions.
 */
export function resolveUserEmail(input: string): string {
  const clean = input.trim().toLowerCase();
  if (clean.includes('@')) return clean;
  return `${clean.replace(/[^a-z0-9._-]/g, '')}@aschoolsystem.edu.pk`;
}

/**
 * Checks synced localStorage user directory (`ams_users_v5_clean`) and dynamic campus credentials
 * to resolve a freshly created user's email from their username.
 */
export function resolveLocalUserEmailByUsername(usernameOrEmail: string): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const clean = (usernameOrEmail || '').trim().toLowerCase().replace(/\s+/g, '');
  const normKey = normalizeUsernameKey(clean);
  if (!clean) return null;

  const keysToInspect = ['ams_users_v5_clean', 'ams_current_user_v5_clean'];
  for (const storageKey of keysToInspect) {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const u of list) {
        if (!u || typeof u !== 'object') continue;
        const uName = String(u.username || '').trim().toLowerCase().replace(/\s+/g, '');
        const uNorm = normalizeUsernameKey(uName);
        const uEmail = String(u.email || '').trim().toLowerCase();
        const isMatch =
          (clean.includes('@') && uEmail === clean) ||
          (uName && uName === clean) ||
          (uNorm && normKey && uNorm === normKey);
        if (isMatch) {
          const authCand = String(u.authEmail || '').trim().toLowerCase();
          if (authCand && authCand.includes('@')) return authCand;
          if (uEmail && uEmail.includes('@')) return uEmail;
        }
      }
    } catch {}
  }
  return null;
}

/**
 * Resolves usernames or updated emails dynamically via Firestore `login_directory`, server endpoint, and local user cache.
 */
export async function resolveUserEmailAsync(input: string): Promise<string> {
  const clean = input.trim().toLowerCase().replace(/\s+/g, '');
  if (clean.includes('@')) {
    try {
      const emailDir = await lookupLoginDirectoryByEmail(clean);
      if (emailDir?.authEmail || emailDir?.email) {
        return (emailDir.authEmail || emailDir.email).toLowerCase();
      }
    } catch {}
    return resolveLocalUserEmailByUsername(clean) || clean;
  }

  // 1. Live Firestore login_directory lookup (works on any browser before auth)
  try {
    const dirEntry = await lookupLoginDirectoryByUsername(clean);
    if (dirEntry?.authEmail || dirEntry?.email) {
      return (dirEntry.authEmail || dirEntry.email).toLowerCase();
    }
  } catch {}

  // 2. Server-side lookup if Admin SDK is active
  try {
    const res = await fetch('/api/platform/resolve-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: clean }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data?.found && (data?.authEmail || data?.email)) {
        return String(data.authEmail || data.email).toLowerCase();
      }
    }
  } catch {}

  // 3. Synchronized localStorage user cache lookup (handles newly created/updated users in same session)
  const localMatch = resolveLocalUserEmailByUsername(clean);
  if (localMatch) {
    return localMatch;
  }

  // 4. Standard institutional domain normalization
  return resolveUserEmail(input);
}

/**
 * Collects ordered candidate auth emails to try when authenticating via email or username.
 */
export async function collectCandidateEmailsForUsername(emailOrUsername: string): Promise<string[]> {
  const cleanInput = (emailOrUsername || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!cleanInput) return [];

  const candidates: string[] = [];
  const pushUnique = (email?: string | null) => {
    const normalized = String(email || '').trim().toLowerCase();
    if (normalized && normalized.includes('@') && !candidates.includes(normalized)) {
      candidates.push(normalized);
    }
  };

  if (cleanInput.includes('@')) {
    try {
      const emailDir = await lookupLoginDirectoryByEmail(cleanInput);
      if (emailDir?.status === 'suspended' || emailDir?.status === 'inactive') {
        throw new Error('Account locked or suspended. Contact your administrator.');
      }
      pushUnique(emailDir?.authEmail);
      pushUnique(emailDir?.email);
    } catch (dirErr: any) {
      if (
        String(dirErr?.message || '').toLowerCase().includes('suspended') ||
        String(dirErr?.message || '').toLowerCase().includes('locked')
      ) {
        throw dirErr;
      }
    }

    try {
      const res = await fetch('/api/platform/resolve-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: cleanInput }),
      });
      if (res.status === 403) {
        const errData = await res.json().catch(() => ({}));
        if (errData?.error === 'ACCOUNT_DISABLED') {
          throw new Error('Account locked or suspended. Contact your administrator.');
        }
      }
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data?.found) {
          pushUnique(data.authEmail);
          pushUnique(data.email);
        }
      }
    } catch (srvErr: any) {
      if (
        String(srvErr?.message || '').toLowerCase().includes('suspended') ||
        String(srvErr?.message || '').toLowerCase().includes('locked')
      ) {
        throw srvErr;
      }
    }

    pushUnique(resolveLocalUserEmailByUsername(cleanInput));
    pushUnique(cleanInput);
    return candidates;
  }

  try {
    const dirEntry = await lookupLoginDirectoryByUsername(cleanInput);
    if (dirEntry?.status === 'suspended' || dirEntry?.status === 'inactive') {
      throw new Error('Account locked or suspended. Contact your administrator.');
    }
    pushUnique(dirEntry?.authEmail);
    pushUnique(dirEntry?.email);
  } catch (dirErr: any) {
    if (String(dirErr?.message || '').toLowerCase().includes('suspended') || String(dirErr?.message || '').toLowerCase().includes('locked')) {
      throw dirErr;
    }
  }

  try {
    const res = await fetch('/api/platform/resolve-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: cleanInput }),
    });
    if (res.status === 403) {
      const errData = await res.json().catch(() => ({}));
      if (errData?.error === 'ACCOUNT_DISABLED') {
        throw new Error('Account locked or suspended. Contact your administrator.');
      }
    }
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data?.found) {
        pushUnique(data.authEmail);
        pushUnique(data.email);
      }
    }
  } catch (srvErr: any) {
    if (String(srvErr?.message || '').toLowerCase().includes('suspended') || String(srvErr?.message || '').toLowerCase().includes('locked')) {
      throw srvErr;
    }
  }

  pushUnique(resolveLocalUserEmailByUsername(cleanInput));

  const cleanUname = cleanInput.replace(/[^a-z0-9._-]/g, '');
  if (cleanUname) {
    pushUnique(`${cleanUname}@institution.edu.pk`);
    pushUnique(`${cleanUname}@aschoolsystem.edu.pk`);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        for (const storageKey of ['aplus_school_clients_v1', 'ams_clients_v5']) {
          const rawClients = window.localStorage.getItem(storageKey);
          if (!rawClients) continue;
          const parsedClients = JSON.parse(rawClients);
          if (Array.isArray(parsedClients)) {
            for (const c of parsedClients) {
              const clientCode = String(c?.code || '')
                .trim()
                .toLowerCase()
                .replace(/[^a-z0-9]/g, '');
              if (clientCode) {
                pushUnique(`${cleanUname}@${clientCode}.edu.pk`);
              }
            }
          }
        }
      } catch {}
    }
  }

  return candidates;
}

/**
 * Authenticates an account strictly through Firebase Authentication
 * and verifies that a registered, active membership or global user exists.
 * Unregistered users cannot auto-create or bypass authentication at any level.
 */
export async function authenticateAccount(emailOrUsername: string, password: string) {
  verifiedProfile = null;
  const cleanInput = (emailOrUsername || '').trim();
  const cleanPassword = (password || '').trim();

  if (!cleanInput || !cleanPassword) {
    throw new Error('Please enter both your email or username and password.');
  }

  // Enforce server-side account lockout and progressive delay before attempting login
  const lockout = await checkServerLoginLockout(cleanInput);
  if (lockout.locked) {
    const mins = Math.ceil(lockout.retryAfterSeconds / 60);
    throw new Error(
      `Account temporarily locked after repeated failed attempts. Please wait ${
        lockout.retryAfterSeconds >= 90 ? `${mins} minutes` : `${lockout.retryAfterSeconds} seconds`
      } before trying again.`
    );
  }
  if (lockout.delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(lockout.delayMs, 3000)));
  }

  interactiveAuthInProgress = true;
  try {
    const candidateEmails = await collectCandidateEmailsForUsername(cleanInput);
    if (candidateEmails.length === 0) {
      await recordServerLoginFailure(cleanInput);
      throw new Error('Invalid email or password.');
    }

    let authenticatedUser: User | null = null;
    let lastAuthErr: any = null;

    // Strictly attempt sign-in against Firebase Auth with registered credentials only
    for (const emailCandidate of candidateEmails) {
      try {
        const credential = await signInWithEmailAndPassword(auth, emailCandidate, cleanPassword);
        authenticatedUser = credential.user;
        break;
      } catch (authErr: any) {
        if (authErr?.code === 'auth/multi-factor-auth-required') {
          const resolver = getMultiFactorResolver(auth, authErr);
          throw new MfaRequiredError(resolver, cleanInput);
        }
        lastAuthErr = authErr;
        const code = String(authErr?.code || '');
        const isRetryableLookupFailure =
          code === 'auth/invalid-credential' ||
          code === 'auth/user-not-found' ||
          code === 'auth/wrong-password' ||
          code === 'auth/invalid-email';
        if (!isRetryableLookupFailure) {
          await recordServerLoginFailure(cleanInput);
          await signOut(auth).catch(() => {});
          throw new Error(mapFirebaseAuthErrorMessage(authErr));
        }
      }
    }

    if (!authenticatedUser) {
      const failStatus = await recordServerLoginFailure(cleanInput);
      await signOut(auth).catch(() => {});
      if (failStatus.locked) {
        const mins = Math.ceil(failStatus.retryAfterSeconds / 60);
        throw new Error(
          `Too many failed attempts. Please wait ${
            failStatus.retryAfterSeconds >= 90 ? `${mins} minutes` : `${failStatus.retryAfterSeconds} seconds`
          } before trying again.`
        );
      }
      throw new Error(mapFirebaseAuthErrorMessage(lastAuthErr));
    }

    // Exchange ID token for short-lived HttpOnly server session cookie (also clears lockout counter server-side)
    await establishServerSessionCookie(authenticatedUser, cleanInput);

    // Resolve authoritative user profile & campus mappings outside retry loop so domain errors surface directly
    const profile = await restoreAccount(authenticatedUser);
    authResolvedOnce = true;
    authResolving = false;
    if (latestProfileCallback) latestProfileCallback(profile);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('aplus-verified-login'));
    }
    notifyAuthStateSubscribers();
    return profile;
  } catch (err) {
    if (err instanceof MfaRequiredError) {
      throw err;
    }
    verifiedProfile = null;
    authResolvedOnce = true;
    authResolving = false;
    notifyAuthStateSubscribers();
    throw err;
  } finally {
    interactiveAuthInProgress = false;
  }
}

/**
 * Signs in securely using Google Sign-in with Firebase Auth (popup flow).
 * Seamlessly authenticates institutional users and provisions Platform Owner privileges.
 */
export async function signInWithGoogle() {
  verifiedProfile = null;
  interactiveAuthInProgress = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const credential = await signInWithPopup(auth, provider);
    await establishServerSessionCookie(credential.user, credential.user.email || undefined);
    const profile = await restoreAccount(credential.user);
    authResolvedOnce = true;
    authResolving = false;
    if (latestProfileCallback) latestProfileCallback(profile);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('aplus-verified-login'));
    }
    notifyAuthStateSubscribers();
    return profile;
  } catch (err) {
    verifiedProfile = null;
    authResolvedOnce = true;
    authResolving = false;
    notifyAuthStateSubscribers();
    throw err;
  } finally {
    interactiveAuthInProgress = false;
  }
}

/**
 * Checks if a Platform Owner account is already initialized in trusted server or database environment
 */
export async function checkPlatformOwnerStatus(): Promise<{ initialized: boolean; ownerEmailMasked?: string }> {
  try {
    const res = await fetch('/api/platform/owner-status');
    if (res.ok) {
      const data = await res.json();
      if (data.initialized !== undefined && data.initialized !== false) {
        return { initialized: Boolean(data.initialized), ownerEmailMasked: data.ownerEmailMasked };
      }
    }
  } catch {}

  // Check cloud Firestore registry
  try {
    const registrySnap = await getDoc(doc(db, 'system_state', 'platform_owner_registry'));
    if (registrySnap.exists()) {
      const data = registrySnap.data();
      if (data?.isInitialized) {
        const rawEmail = String(data?.ownerEmail || '');
        const maskedEmail = rawEmail.includes('@')
          ? rawEmail.replace(/(.{2})(.*)(@.*)/, '$1***$3')
          : 'Registered Owner';
        return { initialized: true, ownerEmailMasked: maskedEmail };
      }
    }
  } catch {}

  // Check local storage marker
  if (typeof window !== 'undefined' && window.localStorage) {
    if (localStorage.getItem('aplus_owner_registered_local') === 'true') {
      const email = localStorage.getItem('aplus_owner_email_local') || '';
      return {
        initialized: true,
        ownerEmailMasked: email ? email.replace(/(.{2})(.*)(@.*)/, '$1***$3') : 'Registered Owner',
      };
    }
  }

  return { initialized: false };
}

/**
 * Sends a password recovery email without revealing whether the account exists.
 */
export async function sendAccountPasswordRecovery(emailOrUsername: string): Promise<string> {
  const genericMessage = 'If an account matches that email address, a password reset link has been sent.';
  try {
    await fetch('/api/auth/password-reset-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AccordLedger' },
      body: JSON.stringify({}),
    }).catch(() => {});

    const email = await resolveUserEmailAsync(emailOrUsername);
    await sendPasswordResetEmail(auth, email);
  } catch (err: any) {
    const code = String(err?.code || '');
    // Rate limits or network errors can be surfaced; missing users stay uniform
    if (code === 'auth/too-many-requests') {
      throw new Error('Too many password reset requests. Please try again later.');
    }
  }
  return genericMessage;
}

/**
 * Completely resets and clears all user accounts and platform owner registry.
 * Enables creating the entire system hierarchy from scratch.
 */
export async function resetAllUsersAndOwner(): Promise<void> {
  verifiedProfile = null;
  let idToken: string | undefined;
  try {
    idToken = await auth.currentUser?.getIdToken?.();
  } catch {}

  // 1. Clear local storage user and owner markers
  if (typeof window !== 'undefined' && window.localStorage) {
    const keysToPurge = [
      'ams_users_v5_clean',
      'aplus_users',
      'users',
      'ams_current_user_v5_clean',
      'ams_impersonation_admin_v1',
      'aplus_current_user',
      'aplus_owner_registered_local',
      'aplus_owner_email_local',
      'ams_production_seeded_v5',
    ];
    keysToPurge.forEach((k) => localStorage.removeItem(k));
    localStorage.setItem('ams_users_v5_clean', JSON.stringify([]));
  }

  // 2. Reset cloud Firestore registry document (while still signed in as owner if possible)
  try {
    const regRef = doc(db, 'system_state', 'platform_owner_registry');
    await setDoc(regRef, {
      isInitialized: false,
      ownerUid: null,
      ownerEmail: null,
      resetAt: new Date().toISOString(),
    }, { merge: true });
  } catch {}

  // 3. Reset backend server registry if available
  try {
    await fetch('/api/platform/reset-scratch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
    });
  } catch {}

  // 4. Sign out of Firebase Auth
  await signOut(auth).catch(() => {});

  // 5. Notify application to reset states
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('aplus-logout'));
    window.dispatchEvent(new Event('aplus-users-purged'));
  }
}

/**
 * Controlled initial platform owner account setup procedure.
 * Enforces transactional execution in a trusted environment with client fallback.
 */
export async function provisionInitialPlatformOwner(
  email: string,
  password: string,
  name?: string,
  bootstrapSecret?: string
) {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please provide a valid platform owner email address.');
  }
  if (!password || password.length < 8) {
    throw new Error('Owner password must be at least 8 characters for security.');
  }

  // 1. Check cloud registry first so already-initialized instances reject unauthenticated overwrites
  try {
    const existingReg = await getDoc(doc(db, 'system_state', 'platform_owner_registry'));
    if (existingReg.exists() && existingReg.data()?.isInitialized) {
      const regEmail = String(existingReg.data()?.ownerEmail || '').toLowerCase();
      const currentUid = auth.currentUser?.uid;
      const regUid = existingReg.data()?.ownerUid;
      if (!currentUid || (regUid && currentUid !== regUid && regEmail !== cleanEmail)) {
        throw new Error(
          'Platform owner account has already been established. Sign in with the registered Platform Owner account.'
        );
      }
    }
  } catch (preErr: any) {
    if (preErr?.message?.includes('already been established')) {
      throw preErr;
    }
  }

  // 2. Try server-side bootstrap first
  let serverHandled = false;
  try {
    const response = await fetch('/api/platform/bootstrap-owner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password, name, bootstrapSecret }),
    });

    const data = await response.json().catch(() => ({}));

    if (response.ok && data.status !== 'client_fallback') {
      serverHandled = true;
    } else if (response.status === 409 || data.error === 'ALREADY_INITIALIZED') {
      throw new Error(
        'Platform owner account has already been established. Privilege elevation can only be performed by an existing authenticated Platform Owner or through verified password recovery.'
      );
    }
  } catch (err: any) {
    if (err.message?.includes('already been established') || err.message?.includes('ALREADY_INITIALIZED')) {
      throw err;
    }
  }

  // 2. Client-side Firebase account creation / sign-in
  interactiveAuthInProgress = true;
  try {
    let user: User;
    if (serverHandled) {
      const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
      user = credential.user;
    } else {
      try {
        const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        user = credential.user;
      } catch (createErr: any) {
        if (createErr.code === 'auth/email-already-in-use') {
          const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
          user = credential.user;
        } else {
          throw createErr;
        }
      }
    }

    // 3. Create or update authoritative membership in Firestore
    const mRef = doc(db, 'memberships', user.uid);
    const ownerMembership = {
      name: name || user.displayName || 'Platform Super Admin (Site Owner)',
      username: cleanEmail.split('@')[0] || 'admin',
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
    };
    await setDoc(mRef, ownerMembership, { merge: true });

    // 4. Update cloud platform owner registry
    try {
      const regRef = doc(db, 'system_state', 'platform_owner_registry');
      await setDoc(regRef, {
        isInitialized: true,
        ownerUid: user.uid,
        ownerEmail: cleanEmail,
        initializedAt: new Date().toISOString(),
      }, { merge: true });
    } catch {}

    // 5. Mirror Platform Owner into global_users & login_directory so owner appears globally in DB
    try {
      await provisionGlobalUserAccount({
        id: 'user-platform-owner',
        uid: user.uid,
        username: ownerMembership.username,
        name: ownerMembership.name,
        email: cleanEmail,
        role: 'level_1_platform_super_admin',
        permissionLevel: 'level_1_platform_super_admin',
        isSuperAdmin: true,
        clientId: null,
        campusId: null,
        permittedCampusIds: ['all'],
        allowedModules: ['all'],
        status: 'active',
      });
    } catch {}

    // 6. Update local storage marker
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem('aplus_owner_registered_local', 'true');
      localStorage.setItem('aplus_owner_email_local', cleanEmail);
    }

    const profile = await restoreAccount(user);
    authResolvedOnce = true;
    authResolving = false;
    if (latestProfileCallback) latestProfileCallback(profile);
    notifyAuthStateSubscribers();
    return profile;
  } finally {
    interactiveAuthInProgress = false;
  }
}

export async function logoutAccount() {
  verifiedProfile = null;
  if (typeof fetch === 'function') {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'X-Requested-With': 'AccordLedger' },
      credentials: 'include',
    }).catch(() => {});
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem('ams_current_user_v5_clean');
      localStorage.removeItem('ams_impersonation_admin_v1');
      localStorage.removeItem('aplus_current_user');
    } catch {}
    window.dispatchEvent(new Event('aplus-logout'));
  }
  await signOut(auth).catch(() => {});
}

export async function restoreAccount(user: User) {
  const uid = String(user?.uid || '').trim();
  if (!uid) {
    throw new Error('Invalid authentication session.');
  }
  const existingPromise = pendingRestoreByUid.get(uid);
  if (existingPromise) {
    return await existingPromise;
  }

  const promise = restoreAccountInternal(user).finally(() => {
    if (pendingRestoreByUid.get(uid) === promise) {
      pendingRestoreByUid.delete(uid);
    }
  });
  pendingRestoreByUid.set(uid, promise);
  return await promise;
}

async function restoreAccountInternal(user: User) {
  const mRef = doc(db, 'memberships', user.uid);
  const snapshot = await getDoc(mRef);
  let membership = snapshot.data();

  if (membership?.status === 'superseded') {
    verifiedProfile = null;
    await signOut(auth).catch(() => {});
    throw new Error('Your login credentials were updated by an administrator. Please sign in with your latest password.');
  }

  const emailLower = user.email?.toLowerCase() || '';
  const membershipUserIdHint = membership?.userId ? String(membership.userId) : undefined;
  const globalUser = await findGlobalUserInCloudByEmailOrUid(
    emailLower,
    user.uid,
    membershipUserIdHint
  ).catch(() => null);

  // Enforce authoritative status from Global User Directory when present
  if (globalUser && globalUser.status && globalUser.status !== 'active') {
    verifiedProfile = null;
    await signOut(auth).catch(() => {});
    throw new Error('Account locked or suspended. Contact your administrator.');
  }

  // Check registered Platform Owner registry status strictly (no hardcoded emails or admin@ bypass)
  let regData: any = null;
  let isRegistryOwner = false;
  try {
    const regSnap = await getDoc(doc(db, 'system_state', 'platform_owner_registry'));
    if (regSnap.exists()) {
      regData = regSnap.data();
      if (
        regData?.isInitialized &&
        (regData?.ownerUid === user.uid || regData?.ownerEmail?.toLowerCase() === emailLower)
      ) {
        isRegistryOwner = true;
      }
    }
  } catch {}

  // If user has no membership yet, strictly require registered global_users or initialized platform_owner_registry
  if (!snapshot.exists()) {
    if (globalUser) {
      const normalizedGlobalLevel = normalizeResolvedPermissionLevel(globalUser.permissionLevel, globalUser.role);
      const isGlobalOwner =
        isRegistryOwner ||
        Boolean(globalUser.isSuperAdmin || normalizedGlobalLevel === 'level_1_platform_super_admin');

      const resolvedGlobalAllowedModules =
        Array.isArray(globalUser.allowedModules) && globalUser.allowedModules.length > 0
          ? globalUser.allowedModules
          : isGlobalOwner || normalizedGlobalLevel === 'level_2_client_super_admin'
          ? ['all']
          : getDefaultModulesForRole(normalizedGlobalLevel, globalUser.role);

      const globalMembership = {
        userId: globalUser.id,
        name: globalUser.name || user.displayName || emailLower.split('@')[0],
        username: globalUser.username || emailLower.split('@')[0],
        email: globalUser.email || emailLower,
        permissionLevel: isGlobalOwner
          ? 'level_1_platform_super_admin'
          : normalizedGlobalLevel || 'level_4_sub_campus_admin',
        role: isGlobalOwner
          ? 'level_1_platform_super_admin'
          : globalUser.role || normalizedGlobalLevel || 'Accountant',
        designation: globalUser.designation || globalUser.role,
        departmentalRole: globalUser.departmentalRole,
        readOnly: Boolean(
          globalUser.readOnly ||
            isUserReadOnlyRole({ role: globalUser.role, permissionLevel: normalizedGlobalLevel })
        ),
        clientId: isGlobalOwner ? null : (globalUser.clientId ?? null),
        campusId: isGlobalOwner ? null : (globalUser.campusId ?? null),
        campusName: isGlobalOwner ? undefined : (globalUser.campusName || undefined),
        permittedCampusIds: globalUser.permittedCampusIds || (globalUser.campusId ? [globalUser.campusId] : ['all']),
        delegatedCampusIds:
          globalUser.delegatedSubCampusIds && globalUser.delegatedSubCampusIds.length > 0
            ? globalUser.delegatedSubCampusIds
            : globalUser.permittedCampusIds || ['all'],
        allowedModules: resolvedGlobalAllowedModules,
        status: globalUser.status || 'active',
        isPlatformAdmin: isGlobalOwner,
        createdAt: globalUser.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await setDoc(mRef, globalMembership, { merge: true });
      membership = globalMembership;
    } else if (isRegistryOwner) {
      const ownerMembership = {
        userId: 'user-platform-owner',
        name: user.displayName || 'Platform Super Admin (Site Owner)',
        username: emailLower.split('@')[0] || 'owner',
        email: emailLower,
        permissionLevel: 'level_1_platform_super_admin',
        role: 'level_1_platform_super_admin',
        clientId: null,
        campusId: null,
        status: 'active',
        allowedModules: ['all'],
        delegatedCampusIds: ['all'],
        createdAt: new Date().toISOString(),
        isPlatformAdmin: true,
      };
      await setDoc(mRef, ownerMembership, { merge: true });
      membership = ownerMembership;
    } else {
      verifiedProfile = null;
      await signOut(auth).catch(() => {});
      throw new Error('Access denied. Account is not registered for institutional access.');
    }
  } else if (globalUser) {
    const normalizedGlobalLevel = normalizeResolvedPermissionLevel(globalUser.permissionLevel, globalUser.role);
    const isGlobalOwner =
      isRegistryOwner ||
      Boolean(globalUser.isSuperAdmin || normalizedGlobalLevel === 'level_1_platform_super_admin');
    const syncedAllowedModules =
      Array.isArray(globalUser.allowedModules) && globalUser.allowedModules.length > 0
        ? globalUser.allowedModules
        : Array.isArray(membership?.allowedModules) && membership.allowedModules.length > 0
        ? membership.allowedModules
        : isGlobalOwner || normalizedGlobalLevel === 'level_2_client_super_admin'
        ? ['all']
        : getDefaultModulesForRole(normalizedGlobalLevel, globalUser.role || membership?.role);

    const syncedMembership = {
      ...membership,
      userId: globalUser.id,
      name: globalUser.name || membership?.name,
      username: globalUser.username || membership?.username,
      email: globalUser.email || membership?.email || emailLower,
      permissionLevel: isGlobalOwner
        ? 'level_1_platform_super_admin'
        : normalizedGlobalLevel || normalizeResolvedPermissionLevel(membership?.permissionLevel, membership?.role),
      role: isGlobalOwner
        ? 'level_1_platform_super_admin'
        : globalUser.role || membership?.role,
      designation: globalUser.designation || membership?.designation || globalUser.role,
      departmentalRole: globalUser.departmentalRole || membership?.departmentalRole,
      readOnly: Boolean(
        globalUser.readOnly !== undefined
          ? globalUser.readOnly
          : isUserReadOnlyRole({
              role: globalUser.role || membership?.role,
              permissionLevel: normalizedGlobalLevel,
              readOnly: membership?.readOnly,
            })
      ),
      clientId: isGlobalOwner ? null : (globalUser.clientId !== undefined ? globalUser.clientId : membership?.clientId),
      campusId: isGlobalOwner ? null : (globalUser.campusId !== undefined ? globalUser.campusId : membership?.campusId),
      campusName: isGlobalOwner ? undefined : (globalUser.campusName || membership?.campusName || undefined),
      permittedCampusIds:
        globalUser.permittedCampusIds && globalUser.permittedCampusIds.length > 0
          ? globalUser.permittedCampusIds
          : membership?.permittedCampusIds,
      delegatedCampusIds: globalUser.delegatedSubCampusIds?.length
        ? globalUser.delegatedSubCampusIds
        : membership?.delegatedCampusIds,
      allowedModules: syncedAllowedModules,
      isPlatformAdmin: isGlobalOwner || Boolean(membership?.isPlatformAdmin && isRegistryOwner),
      status: globalUser.status || membership?.status,
      updatedAt: globalUser.updatedAt || membership?.updatedAt,
    };

    if (
      membership?.userId !== syncedMembership.userId ||
      membership?.permissionLevel !== syncedMembership.permissionLevel ||
      membership?.role !== syncedMembership.role ||
      membership?.status !== syncedMembership.status ||
      membership?.campusId !== syncedMembership.campusId ||
      membership?.campusName !== syncedMembership.campusName ||
      membership?.clientId !== syncedMembership.clientId ||
      JSON.stringify(membership?.delegatedCampusIds || []) !== JSON.stringify(syncedMembership.delegatedCampusIds || []) ||
      JSON.stringify(membership?.allowedModules || []) !== JSON.stringify(syncedMembership.allowedModules || []) ||
      JSON.stringify(membership?.permittedCampusIds || []) !== JSON.stringify(syncedMembership.permittedCampusIds || [])
    ) {
      // AWAIT membership sync before signaling login ready so Firestore rules authorize tenant reads immediately
      try {
        await setDoc(mRef, syncedMembership, { merge: true });
        membership = syncedMembership;
      } catch (mSyncErr: any) {
        console.warn('[Auth] Membership self-sync deferred:', mSyncErr?.code || mSyncErr?.message);
        // Keep all server-confirmed membership authorization fields if rules prevented self-updating them
        membership = {
          ...syncedMembership,
          clientId: membership?.clientId ?? syncedMembership.clientId,
          permissionLevel: membership?.permissionLevel ?? syncedMembership.permissionLevel,
          campusId: membership?.campusId ?? syncedMembership.campusId,
          delegatedCampusIds: membership?.delegatedCampusIds ?? syncedMembership.delegatedCampusIds,
          role: membership?.role ?? syncedMembership.role,
          readOnly: membership?.readOnly ?? syncedMembership.readOnly,
        };
      }
    } else {
      membership = syncedMembership;
    }
  }

  // Verify active registration for Levels 2-5 while recovering from global_users query lag when active membership exists
  if (snapshot.exists() && membership?.status === 'active') {
    const isVerifiedOwnerMember =
      isRegistryOwner ||
      ((membership?.isPlatformAdmin === true ||
        membership?.permissionLevel === 'level_1_platform_super_admin') &&
        (!regData?.isInitialized || regData?.ownerUid === user.uid || regData?.ownerEmail?.toLowerCase() === emailLower));

    if (!globalUser) {
      if (isVerifiedOwnerMember) {
        const mirrorUsername = membership.username || emailLower.split('@')[0] || 'owner';
        await provisionGlobalUserAccount({
          id: 'user-platform-owner',
          uid: user.uid,
          username: mirrorUsername,
          name: membership.name || user.displayName || mirrorUsername,
          email: emailLower,
          role: 'level_1_platform_super_admin',
          permissionLevel: 'level_1_platform_super_admin',
          isSuperAdmin: true,
          clientId: null,
          campusId: null,
          permittedCampusIds: ['all'],
          delegatedSubCampusIds: ['all'],
          allowedModules: ['all'],
          status: 'active',
        }).catch(() => {});
      } else {
        const lookupUsername = String(membership.username || emailLower.split('@')[0] || '').trim();
        const dirEntry = lookupUsername
          ? await lookupLoginDirectoryByUsername(lookupUsername).catch(() => null)
          : null;
        if (dirEntry && (dirEntry.status === 'suspended' || dirEntry.status === 'inactive')) {
          verifiedProfile = null;
          await signOut(auth).catch(() => {});
          throw new Error('This registered user account has been removed or disabled. Contact your administrator.');
        }

        // Active memberships/{uid} was provisioned by an authorized admin; backfill global_users & login_directory cleanly
        const recoveredLevel = normalizeResolvedPermissionLevel(membership?.permissionLevel, membership?.role);
        const recoveredRole = membership?.role || recoveredLevel || 'Accountant';
        const recoveredId = String(membership?.userId || dirEntry?.userId || `usr-${normalizeUsernameKey(lookupUsername || user.uid)}`).trim();
        const recoveredModules =
          Array.isArray(membership?.allowedModules) && membership.allowedModules.length > 0
            ? membership.allowedModules
            : recoveredLevel === 'level_2_client_super_admin'
            ? ['all']
            : getDefaultModulesForRole(recoveredLevel, recoveredRole);

        await provisionGlobalUserAccount({
          id: recoveredId,
          uid: user.uid,
          username: lookupUsername || emailLower.split('@')[0] || 'user',
          name: membership?.name || user.displayName || lookupUsername || 'Campus User',
          email: membership?.email || emailLower,
          role: recoveredRole,
          permissionLevel: recoveredLevel,
          isSuperAdmin: false,
          clientId: membership?.clientId ?? null,
          campusId: membership?.campusId ?? null,
          permittedCampusIds:
            Array.isArray(membership?.permittedCampusIds) && membership.permittedCampusIds.length > 0
              ? membership.permittedCampusIds
              : membership?.campusId
              ? [String(membership.campusId)]
              : ['all'],
          delegatedSubCampusIds: Array.isArray(membership?.delegatedCampusIds) ? membership.delegatedCampusIds : [],
          allowedModules: recoveredModules,
          status: 'active',
          designation: membership?.designation || recoveredRole,
          departmentalRole: membership?.departmentalRole,
          readOnly: Boolean(membership?.readOnly),
        }).catch(() => {});
      }
    } else if (!globalUser.uid) {
      setDoc(
        doc(db, 'global_users', globalUser.id),
        { uid: user.uid, updatedAt: new Date().toISOString() },
        { merge: true }
      ).catch(() => {});
    }
  }

  // Enforce campus login access control if user is bound to a specific campus
  let credentialCampusName: string | undefined;
  const boundCampusId = membership?.campusId;
  if (
    boundCampusId &&
    boundCampusId !== 'all' &&
    membership?.permissionLevel !== 'level_1_platform_super_admin' &&
    !membership?.isPlatformAdmin
  ) {
    try {
      const campCredSnap = await getDoc(doc(db, 'campus_credentials', String(boundCampusId)));
      if (campCredSnap.exists()) {
        const cData = campCredSnap.data();
        if (cData?.campusName) {
          credentialCampusName = String(cData.campusName);
        }
        if (cData?.status === 'suspended' || cData?.status === 'locked') {
          verifiedProfile = null;
          await signOut(auth).catch(() => {});
          throw new Error('Campus login portal is currently suspended or locked by the administrator.');
        }
      }
    } catch (campErr: any) {
      if (String(campErr?.message || '').includes('Campus login portal')) {
        throw campErr;
      }
    }
  }

  if (membership?.status !== 'active') {
    verifiedProfile = null;
    await signOut(auth).catch(() => {});
    throw new Error('Account locked or suspended. Contact your administrator.');
  }

  const roles: Record<string, string> = {
    level_1_platform_super_admin: 'level_1_platform_super_admin',
    level_2_client_super_admin: 'level_2_client_super_admin',
    level_3_main_campus_admin: 'level_3_main_campus_admin',
    level_4_sub_campus_admin: 'level_4_sub_campus_admin',
    level_5_departmental_staff: 'campus_accountant',
    level_5_departmental_user: 'campus_accountant',
  };

  const normalizedLevel = normalizeResolvedPermissionLevel(membership?.permissionLevel, membership?.role);
  const isOwner = Boolean(
    isRegistryOwner ||
    Boolean(globalUser && (globalUser.isSuperAdmin || normalizeResolvedPermissionLevel(globalUser.permissionLevel, globalUser.role) === 'level_1_platform_super_admin')) ||
    ((membership?.isPlatformAdmin === true || normalizedLevel === 'level_1_platform_super_admin') &&
      (!regData?.isInitialized || regData?.ownerUid === user.uid || regData?.ownerEmail?.toLowerCase() === emailLower))
  );

  let resolvedId = membership?.userId || user.uid;
  if (isOwner && !membership?.userId) {
    resolvedId = 'user-platform-owner';
  }

  const assignedRole = isOwner
    ? 'level_1_platform_super_admin'
    : (membership.role || roles[normalizedLevel] || 'level_2_client_super_admin');
  const resolvedUsername =
    membership.username || (user.email?.split('@')[0] || user.email || 'user');
  const effectivePermissionLevel = isOwner ? 'level_1_platform_super_admin' : normalizedLevel;
  const resolvedCampusId = isOwner ? null : (membership.campusId ?? null);
  const resolvedPermittedCampuses =
    Array.isArray(membership.permittedCampusIds) && membership.permittedCampusIds.length > 0
      ? membership.permittedCampusIds
      : resolvedCampusId
      ? [resolvedCampusId]
      : ['all'];
  const resolvedAllowedModules =
    Array.isArray(membership.allowedModules) && membership.allowedModules.length > 0
      ? membership.allowedModules
      : isOwner || effectivePermissionLevel === 'level_2_client_super_admin'
      ? ['all']
      : getDefaultModulesForRole(effectivePermissionLevel, assignedRole);
  const resolvedReadOnly = Boolean(
    !isOwner &&
      (membership.readOnly ||
        isUserReadOnlyRole({ role: assignedRole, permissionLevel: effectivePermissionLevel }))
  );

  verifiedProfile = {
    id: resolvedId,
    uid: user.uid,
    username: resolvedUsername,
    email: globalUser?.email || membership?.email || user.email || emailLower,
    authEmail: user.email || emailLower,
    name: membership.name || (isOwner ? 'Platform Super Admin (Site Owner)' : user.email || 'Campus Administrator'),
    role: assignedRole,
    permissionLevel: effectivePermissionLevel,
    isSuperAdmin: isOwner,
    clientId: isOwner ? null : (membership.clientId ?? null),
    campusId: resolvedCampusId,
    campusName: isOwner ? undefined : (credentialCampusName || globalUser?.campusName || membership?.campusName || undefined),
    permittedCampusIds: resolvedPermittedCampuses,
    allowedModules: resolvedAllowedModules,
    delegatedCampusIds: membership.delegatedCampusIds || [],
    delegatedSubCampusIds: membership.delegatedCampusIds || [],
    designation: membership.designation || assignedRole,
    departmentalRole: membership.departmentalRole,
    readOnly: resolvedReadOnly,
    status: membership.status,
  };

  // Synchronize verified session profile to both session & directory localStorage keys before signaling ready
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      localStorage.setItem('ams_current_user_v5_clean', JSON.stringify(verifiedProfile));
    } catch {}
    syncUserRecordToLocalStorageCache({
      id: verifiedProfile.id,
      uid: verifiedProfile.uid,
      username: verifiedProfile.username,
      name: verifiedProfile.name,
      email: verifiedProfile.email,
      authEmail: verifiedProfile.authEmail,
      role: verifiedProfile.role,
      permissionLevel: verifiedProfile.permissionLevel,
      isSuperAdmin: verifiedProfile.isSuperAdmin,
      clientId: verifiedProfile.clientId,
      campusId: verifiedProfile.campusId,
      campusName: verifiedProfile.campusName,
      permittedCampusIds: verifiedProfile.permittedCampusIds,
      delegatedSubCampusIds: verifiedProfile.delegatedSubCampusIds,
      allowedModules: verifiedProfile.allowedModules,
      designation: verifiedProfile.designation,
      departmentalRole: verifiedProfile.departmentalRole,
      readOnly: verifiedProfile.readOnly,
      status: 'active',
      syncedToCloud: true,
      createdAt: membership?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    window.dispatchEvent(new Event('aplus-verified-login'));
  }
  return verifiedProfile;
}

/**
 * Initializes automatic background session recovery and ensures full profile, permission level,
 * and campus mapping resolution completes cleanly before InnerApp finishes rendering.
 */
let latestProfileCallback: ((profile: any) => void) | undefined;

export function initAuthListener(
  onProfileReady?: (profile: any) => void,
  onResolutionStateChange?: (state: AuthResolutionState) => void
) {
  if (onProfileReady) {
    latestProfileCallback = onProfileReady;
  }
  if (onResolutionStateChange) {
    authStateSubscribers.add(onResolutionStateChange);
  }

  // If Firebase auth state has already resolved once on a prior mount, emit synchronized snapshot immediately
  if (authResolvedOnce) {
    if (onProfileReady) {
      onProfileReady(verifiedProfile);
    }
    if (onResolutionStateChange) {
      onResolutionStateChange(getAuthResolutionState());
    }
  }

  if (authListenerAttached) {
    return () => {
      if (onResolutionStateChange) {
        authStateSubscribers.delete(onResolutionStateChange);
      }
    };
  }
  authListenerAttached = true;
  authResolving = true;
  notifyAuthStateSubscribers();

  onAuthStateChanged(auth, async (user) => {
    if (interactiveAuthInProgress) {
      return;
    }

    authResolving = true;
    notifyAuthStateSubscribers();

    if (user) {
      try {
        const profile = await restoreAccount(user);
        authResolvedOnce = true;
        authResolving = false;
        if (latestProfileCallback) latestProfileCallback(profile);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('aplus-verified-login'));
        }
        notifyAuthStateSubscribers();
      } catch (err) {
        console.warn('Membership verification pending or failed for signed-in Firebase user:', err);
        verifiedProfile = null;
        authResolvedOnce = true;
        authResolving = false;
        if (latestProfileCallback) latestProfileCallback(null);
        notifyAuthStateSubscribers();
      }
    } else {
      verifiedProfile = null;
      authResolvedOnce = true;
      authResolving = false;
      if (latestProfileCallback) latestProfileCallback(null);
      notifyAuthStateSubscribers();
    }
  });

  return () => {
    if (onResolutionStateChange) {
      authStateSubscribers.delete(onResolutionStateChange);
    }
  };
}
