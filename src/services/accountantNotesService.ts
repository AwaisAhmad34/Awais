import {
  collection,
  deleteDoc,
  doc,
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

export function subscribeAccountantQuickNotes(params: {
  clientId: string;
  onNotesUpdate: (notes: AccountantQuickNote[], source: 'local' | 'cloud') => void;
  onSyncError?: (errorInfo: FirestoreErrorInfo) => void;
}): () => void {
  const { clientId, onNotesUpdate, onSyncError } = params;
  const safeClientId = String(clientId || 'client-aplus').trim() || 'client-aplus';

  // Immediately hydrate local notes synchronously
  const initialLocal = loadLocalQuickNotes(safeClientId);
  onNotesUpdate(initialLocal, 'local');

  let snapshotUnsub: Unsubscribe | null = null;
  let cancelled = false;

  const attachCloudListener = () => {
    if (cancelled || snapshotUnsub) return;
    if (!auth.currentUser?.uid) return;

    const colPath = getAccountantNotesCollectionPath(safeClientId);
    const notesQuery = query(
      collection(db, colPath),
      where('clientId', '==', safeClientId),
      limit(120)
    );

    snapshotUnsub = onSnapshot(
      notesQuery,
      (snapshot) => {
        if (cancelled) return;
        const cloudNotes: AccountantQuickNote[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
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

        const merged = mergeQuickNotesLists(cloudNotes, loadLocalQuickNotes(safeClientId));
        saveLocalQuickNotes(safeClientId, merged);
        onNotesUpdate(merged, 'cloud');
      },
      (error) => {
        const errInfo = buildFirestoreErrorInfo(error, OperationType.LIST, colPath);
        console.error('Firestore Error: ', JSON.stringify(errInfo));
        onSyncError?.(errInfo);
      }
    );
  };

  if (auth.currentUser?.uid) {
    attachCloudListener();
  }

  const authUnsub = onAuthStateChanged(auth, (firebaseUser) => {
    if (cancelled) return;
    if (firebaseUser?.uid) {
      attachCloudListener();
    } else if (snapshotUnsub) {
      snapshotUnsub();
      snapshotUnsub = null;
    }
  });

  return () => {
    cancelled = true;
    authUnsub();
    if (snapshotUnsub) {
      snapshotUnsub();
      snapshotUnsub = null;
    }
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
    await setDoc(doc(db, colPath, savedNote.id), cleanDoc, { merge: true });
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
