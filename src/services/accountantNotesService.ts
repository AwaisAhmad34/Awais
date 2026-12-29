import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../firebase';
import {
  type AccountantQuickNote,
  mergeQuickNotesLists,
  sanitizeQuickNotePayload,
  sortQuickNotes,
} from '../utils/accountantQuickNotes';

export const ACCOUNTANT_QUICK_NOTES_STORAGE_KEY = 'aplus_accountant_quick_notes_v1';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function getStorageKey(clientId: string): string {
  const safeClient = String(clientId || 'client-aplus')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_');
  return `${ACCOUNTANT_QUICK_NOTES_STORAGE_KEY}_${safeClient}`;
}

export function loadLocalQuickNotes(clientId: string): AccountantQuickNote[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(clientId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortQuickNotes(
      parsed
        .filter((item) => item && typeof item.text === 'string' && item.text.trim())
        .map((item) => sanitizeQuickNotePayload({ ...item, clientId }))
    );
  } catch {
    return [];
  }
}

export function saveLocalQuickNotes(clientId: string, notes: AccountantQuickNote[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const normalized = sortQuickNotes(notes).slice(0, 150);
    window.localStorage.setItem(getStorageKey(clientId), JSON.stringify(normalized));
  } catch {
    // Ignore storage quota warnings gracefully
  }
}

function stripUndefinedFields<T extends Record<string, any>>(obj: T): T {
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      clean[key] = value;
    }
  }
  return clean as T;
}

export function getAccountantNotesCollectionPath(clientId: string): string {
  const safeClient = String(clientId || 'client-aplus')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_');
  return `organizations/${safeClient}/accountant_notes`;
}

const READ_ONLY_ROLES = new Set([
  'viewer',
  'auditor',
  'senior_auditor',
  'internal_auditor',
  'read_only',
  'readonly',
  'observer',
]);

type NotesCloudScope =
  | { mode: 'none' }
  | { mode: 'tenant_all' }
  | { mode: 'campuses'; campusIds: string[] };

function isPermissionDeniedError(error: unknown): boolean {
  const code = String((error as { code?: unknown } | null)?.code || '').toLowerCase();
  const message = String(
    error instanceof Error
      ? error.message
      : (error as { message?: unknown } | null)?.message || error || ''
  ).toLowerCase();
  return code === 'permission-denied' || message.includes('missing or insufficient permissions');
}

async function resolveAccountantNotesQueryScope(safeClientId: string): Promise<NotesCloudScope> {
  const user = auth.currentUser;
  if (!user?.uid) return { mode: 'none' };

  if (
    user.emailVerified === true &&
    String(user.email || '').trim().toLowerCase() === 'bajwaahmedsaad345@gmail.com'
  ) {
    return { mode: 'tenant_all' };
  }

  try {
    const membershipSnap = await getDoc(doc(db, 'memberships', user.uid));
    if (!membershipSnap.exists()) {
      return { mode: 'none' };
    }
    const membership = membershipSnap.data() as Record<string, any>;
    if (membership?.status !== 'active') {
      return { mode: 'none' };
    }

    const permissionLevel = String(membership?.permissionLevel || '').trim();
    const role = String(membership?.role || '').trim();
    const isPlatformAdmin =
      permissionLevel === 'level_1_platform_super_admin' || membership?.isPlatformAdmin === true;

    if (isPlatformAdmin) {
      return { mode: 'tenant_all' };
    }

    const membershipClientId =
      membership?.clientId === null || membership?.clientId === undefined
        ? ''
        : String(membership.clientId).trim();
    const belongsToTenant =
      membershipClientId === safeClientId ||
      (safeClientId === 'client-aplus' && !membershipClientId);

    if (!belongsToTenant) {
      return { mode: 'none' };
    }

    const isWritable = membership?.readOnly !== true && !READ_ONLY_ROLES.has(role);
    const isClientAdmin =
      isWritable &&
      (permissionLevel === 'level_2_client_super_admin' || role === 'level_2_client_super_admin');

    const ownCampusId = String(membership?.campusId || '').trim();
    if (isClientAdmin || ownCampusId === 'all') {
      return { mode: 'tenant_all' };
    }

    const delegated = Array.isArray(membership?.delegatedCampusIds)
      ? membership.delegatedCampusIds
          .map((c: unknown) => String(c || '').trim())
          .filter((c: string) => Boolean(c) && c !== 'all')
      : [];
    const allowedCampusIds = Array.from(
      new Set([...(ownCampusId && ownCampusId !== 'all' ? [ownCampusId] : []), ...delegated])
    );

    if (allowedCampusIds.length === 0) {
      return { mode: 'none' };
    }

    return { mode: 'campuses', campusIds: allowedCampusIds };
  } catch {
    return { mode: 'none' };
  }
}

export function subscribeAccountantQuickNotes(params: {
  clientId: string;
  userId?: string | null;
  campusId?: string | null;
  onNotesUpdate: (notes: AccountantQuickNote[], source: 'local' | 'cloud') => void;
  onSyncError?: (errorInfo: FirestoreErrorInfo) => void;
}): () => void {
  const { clientId, onNotesUpdate, onSyncError } = params;
  const safeClientId = String(clientId || 'client-aplus').trim() || 'client-aplus';

  // Immediately hydrate local notes synchronously
  const initialLocal = loadLocalQuickNotes(safeClientId);
  onNotesUpdate(initialLocal, 'local');

  let snapshotUnsubs: Unsubscribe[] = [];
  let cancelled = false;
  let attachGeneration = 0;

  const detachSnapshots = () => {
    if (snapshotUnsubs.length === 0) return;
    const toClose = snapshotUnsubs;
    snapshotUnsubs = [];
    toClose.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    });
  };

  const mapSnapshotDocs = (snapshot: {
    forEach: (cb: (docSnap: { id: string; data: () => unknown }) => void) => void;
  }): AccountantQuickNote[] => {
    const cloudNotes: AccountantQuickNote[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as Record<string, any> | undefined;
      if (data && typeof data.text === 'string' && data.text.trim()) {
        cloudNotes.push(
          sanitizeQuickNotePayload({
            ...(data as Partial<AccountantQuickNote>),
            id: docSnap.id,
            clientId: safeClientId,
            text: data.text,
          })
        );
      }
    });
    return cloudNotes;
  };

  const attachCloudListener = async () => {
    if (cancelled || snapshotUnsubs.length > 0) return;
    if (!auth.currentUser?.uid) return;

    const currentGen = ++attachGeneration;
    const scope = await resolveAccountantNotesQueryScope(safeClientId);
    if (cancelled || currentGen !== attachGeneration || !auth.currentUser?.uid) return;
    if (scope.mode === 'none') return;

    const colPath = getAccountantNotesCollectionPath(safeClientId);
    const colRef = collection(db, colPath);
    const campusBuckets = new Map<string, AccountantQuickNote[]>();

    const emitMerged = () => {
      if (cancelled || currentGen !== attachGeneration) return;
      const allCloudNotes: AccountantQuickNote[] = [];
      campusBuckets.forEach((bucket) => {
        allCloudNotes.push(...bucket);
      });
      const merged = mergeQuickNotesLists(allCloudNotes, loadLocalQuickNotes(safeClientId));
      saveLocalQuickNotes(safeClientId, merged);
      onNotesUpdate(merged, 'cloud');
    };

    const handleListenerError = (error: unknown) => {
      if (cancelled || currentGen !== attachGeneration) return;
      const errInfo = buildFirestoreErrorInfo(error, OperationType.LIST, colPath);
      if (isPermissionDeniedError(error)) {
        detachSnapshots();
        console.warn('[QuickNotes] Cloud listener skipped due to access scope:', colPath);
      } else {
        console.error('Firestore Error: ', JSON.stringify(errInfo));
      }
      onSyncError?.(errInfo);
    };

    const queries: Array<{ key: string; q: ReturnType<typeof query> }> =
      scope.mode === 'tenant_all'
        ? [
            {
              key: '__all__',
              q: query(colRef, where('clientId', '==', safeClientId), limit(120)),
            },
          ]
        : scope.campusIds.length <= 10
        ? scope.campusIds.map((cid) => ({
            key: cid,
            q: query(
              colRef,
              where('clientId', '==', safeClientId),
              where('campusId', '==', cid),
              limit(120)
            ),
          }))
        : [
            {
              key: '__multi__',
              q: query(
                colRef,
                where('clientId', '==', safeClientId),
                where('campusId', 'in', scope.campusIds.slice(0, 30)),
                limit(120)
              ),
            },
          ];

    snapshotUnsubs = queries.map(({ key, q }) =>
      onSnapshot(
        q,
        (snapshot) => {
          if (cancelled || currentGen !== attachGeneration) return;
          campusBuckets.set(key, mapSnapshotDocs(snapshot));
          emitMerged();
        },
        handleListenerError
      )
    );
  };

  if (auth.currentUser?.uid) {
    void attachCloudListener();
  }

  const authUnsub = onAuthStateChanged(auth, (firebaseUser) => {
    if (cancelled) return;
    if (firebaseUser?.uid) {
      void attachCloudListener();
    } else {
      attachGeneration += 1;
      detachSnapshots();
    }
  });

  return () => {
    cancelled = true;
    attachGeneration += 1;
    authUnsub();
    detachSnapshots();
  };
}

export async function saveAccountantQuickNote(
  noteInput: Partial<AccountantQuickNote> & { text: string; clientId: string },
  currentNotes: AccountantQuickNote[]
): Promise<{ notes: AccountantQuickNote[]; savedNote: AccountantQuickNote; syncedToCloud: boolean }> {
  const savedNote = sanitizeQuickNotePayload(noteInput);
  const nextNotes = mergeQuickNotesLists([savedNote], currentNotes);
  saveLocalQuickNotes(savedNote.clientId, nextNotes);

  if (!auth.currentUser?.uid) {
    return { notes: nextNotes, savedNote, syncedToCloud: false };
  }

  const colPath = getAccountantNotesCollectionPath(savedNote.clientId);
  const docPath = `${colPath}/${savedNote.id}`;
  try {
    const cleanDoc = stripUndefinedFields(savedNote);
    await setDoc(doc(db, colPath, savedNote.id), cleanDoc);
    return { notes: nextNotes, savedNote, syncedToCloud: true };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, docPath);
    } catch {
      // Keep local persistence active and surface offline/cloud fallback gracefully
    }
    return { notes: nextNotes, savedNote, syncedToCloud: false };
  }
}

export async function deleteAccountantQuickNote(
  clientId: string,
  noteId: string,
  currentNotes: AccountantQuickNote[]
): Promise<{ notes: AccountantQuickNote[]; syncedToCloud: boolean }> {
  const safeClient = String(clientId || 'client-aplus').trim() || 'client-aplus';
  const nextNotes = currentNotes.filter((n) => n.id !== noteId);
  saveLocalQuickNotes(safeClient, nextNotes);

  if (!auth.currentUser?.uid) {
    return { notes: nextNotes, syncedToCloud: false };
  }

  const colPath = getAccountantNotesCollectionPath(safeClient);
  const docPath = `${colPath}/${noteId}`;
  try {
    await deleteDoc(doc(db, colPath, noteId));
    return { notes: nextNotes, syncedToCloud: true };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.DELETE, docPath);
    } catch {
      // Preserve local removal cleanly if cloud fails
    }
    return { notes: nextNotes, syncedToCloud: false };
  }
}

export async function clearCompletedAccountantQuickNotes(
  clientId: string,
  completedIds: string[],
  currentNotes: AccountantQuickNote[]
): Promise<{ notes: AccountantQuickNote[]; syncedToCloud: boolean }> {
  const safeClient = String(clientId || 'client-aplus').trim() || 'client-aplus';
  const removeSet = new Set(completedIds);
  const nextNotes = currentNotes.filter((n) => !removeSet.has(n.id));
  saveLocalQuickNotes(safeClient, nextNotes);

  if (!auth.currentUser?.uid || completedIds.length === 0) {
    return { notes: nextNotes, syncedToCloud: false };
  }

  const colPath = getAccountantNotesCollectionPath(safeClient);
  try {
    const batch = writeBatch(db);
    completedIds.slice(0, 100).forEach((id) => {
      batch.delete(doc(db, colPath, id));
    });
    await batch.commit();
    return { notes: nextNotes, syncedToCloud: true };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.DELETE, colPath);
    } catch {
      // Preserve local cleanup cleanly
    }
    return { notes: nextNotes, syncedToCloud: false };
  }
}
