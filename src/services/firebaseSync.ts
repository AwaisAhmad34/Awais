import { getVerifiedProfile } from './secureAuthentication';
import {
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  writeBatch,
  collection,
  getDocs,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../firebase';
import {
  saveStoredSchoolClients,
  getStoredSchoolClients,
  subscribeSchoolClientsFromCloud,
} from './platformSiteAdminService';
import {
  fetchGlobalUsersFromCloud,
  subscribeToGlobalUsersFromCloud,
  normalizeAndDeduplicateGlobalUsers,
  reconcileGlobalUsersLoginDirectory,
  type GlobalUserRecord,
} from './globalUserSyncService';
import {
  RealtimeAutoSyncScheduler,
  type SyncFingerprintInput,
} from './realtimeSyncScheduler';
import {
  OFFICIAL_157_CHART_OF_ACCOUNTS,
  mergeOfficial157ChartOfAccounts,
} from '../data/officialChartOfAccounts157';
import { clearAllRecentVoucherSearches } from './recentSearchesIndexedDb';
import {
  clearOperationalLocalStorage,
  importAll157ChartOfAccountsToCloud,
  wipeOperationalDataPreserveCoreStructure,
} from './productionResetService';
import {
  mergeCloudCollections,
  sortRecordsByDateDesc,
  buildOrgScopedStateSlices,
  buildBoundedLiveStateSnapshot,
  computeRecordSyncSignature,
} from '../utils/cloudCollectionMerge';
import { resolveCanonicalCampusId } from '../utils/campusBinding';

export { mergeCloudCollections, sortRecordsByDateDesc, buildOrgScopedStateSlices };

export type SyncStatus =
  | 'connecting'
  | 'saved_to_cloud'
  | 'saved_locally_pending'
  | 'synchronizing'
  | 'sync_failed'
  | 'conflict'
  | 'connected'
  | 'offline'
  | 'idle'
  | 'error';

export interface CloudSyncStats {
  lastSyncedAt: string | null;
  lastCloudLoadAt?: string | null;
  autoSyncActive?: boolean;
  autoSyncIntervalMs?: number;
  status: SyncStatus;
  message?: string;
  activeTenant?: string;
  activeCampus?: string;
  authenticatedUser?: string;
  offlinePendingCount?: number;
  indexedDbCached?: boolean;
  conflictDetails?: string;
}

type Listener = (stats: CloudSyncStats) => void;
const listeners = new Set<Listener>();

let syncInitialized = false;
let cloudHydrated = false;
let activeUnsubscribers: Unsubscribe[] = [];
let autoSyncEnabled = true;
let syncScheduler: RealtimeAutoSyncScheduler | null = null;
let lastAppliedCloudUpdatedAt = '';
let lastOwnWriteStamp = 0;
let lastSeenDataResetEpoch = 0;
let activeTrashIds = new Set<string>();
let activeSyncGeneration = 0;
let instantBroadcastChannel: BroadcastChannel | null = null;
let activeSyncUserKey = '';
let syncInFlightKey = '';
let syncInFlightPromise: Promise<void> | null = null;
const lastSyncedRecordSigs = new Map<string, string>();
let lastOverflowPullAt = 0;
let lastPermRetryAt = 0;
let permRetryAttempts = 0;
let lastServerMembershipCampusId: string | undefined;
let lastServerMembershipDelegatedCampusIds: string[] | undefined;
let lastServerMembershipClientId: string | undefined;
let lastSubcollectionPullAt = 0;

function sanitizeFirestoreDocId(rawId: unknown): string {
  const cleaned = String(rawId ?? '').trim();
  if (!cleaned) return '';
  if (/^[a-zA-Z0-9_-]{1,128}$/.test(cleaned)) return cleaned;
  const safe = cleaned.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return safe.slice(0, 128);
}

const TRASH_STORAGE_PREFIX = 'aplus_deleted_record_ids_v1:';
const MAX_PERSISTED_TRASH_IDS = 2000;

function getTrashStorageKey(orgId?: string): string {
  const safeOrg = String(orgId || getEffectiveClientId() || 'client-aplus').trim() || 'client-aplus';
  return `${TRASH_STORAGE_PREFIX}${safeOrg}`;
}

function loadPersistentTrashIds(orgId?: string): Set<string> {
  const result = new Set<string>();
  if (typeof localStorage === 'undefined') return result;
  try {
    const raw = localStorage.getItem(getTrashStorageKey(orgId));
    if (!raw) return result;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const id of parsed) {
        if (id) result.add(String(id));
      }
    }
  } catch {}
  return result;
}

function addPersistentTrashIds(ids: Iterable<string>, orgId?: string): Set<string> {
  const merged = loadPersistentTrashIds(orgId);
  let changed = false;
  for (const rawId of ids) {
    const id = String(rawId ?? '').trim();
    if (!id) continue;
    activeTrashIds.add(id);
    if (!merged.has(id)) {
      merged.add(id);
      changed = true;
    }
  }
  if (changed && typeof localStorage !== 'undefined') {
    try {
      const arr = Array.from(merged);
      const bounded = arr.length > MAX_PERSISTED_TRASH_IDS ? arr.slice(arr.length - MAX_PERSISTED_TRASH_IDS) : arr;
      localStorage.setItem(getTrashStorageKey(orgId), JSON.stringify(bounded));
    } catch {}
  }
  return merged;
}

function mergeTrashSets(orgId: string | undefined, ...sets: Array<Set<string> | undefined>): Set<string> {
  const merged = loadPersistentTrashIds(orgId);
  for (const id of activeTrashIds) {
    if (id) merged.add(id);
  }
  for (const s of sets) {
    if (!s) continue;
    for (const id of s) {
      if (id) merged.add(String(id));
    }
  }
  return merged;
}

function isRecordTrashed(item: any, docId?: string): boolean {
  if (!item) return true;
  if (item.deletedAt) return true;
  const rawId = item.id !== undefined && item.id !== null ? String(item.id) : '';
  if (rawId && activeTrashIds.has(rawId)) return true;
  if (docId && activeTrashIds.has(docId)) return true;
  return false;
}

function resetSessionSyncCursors() {
  cloudHydrated = false;
  lastAppliedCloudUpdatedAt = '';
  lastOwnWriteStamp = 0;
  lastSeenDataResetEpoch = 0;
  activeTrashIds = new Set();
  lastSyncedRecordSigs.clear();
  lastOverflowPullAt = 0;
  lastPermRetryAt = 0;
  permRetryAttempts = 0;
  lastServerMembershipCampusId = undefined;
  lastServerMembershipDelegatedCampusIds = undefined;
  lastServerMembershipClientId = undefined;
  lastSubcollectionPullAt = 0;
  activeSyncUserKey = '';
  syncInFlightKey = '';
  syncInFlightPromise = null;
}

function canWriteRecordForCurrentUser(
  item: any,
  isAdmin: boolean,
  profile: any,
  campusesList: any[] = []
): boolean {
  if (isAdmin) return true;
  if (profile?.readOnly) return false;
  const ownCid = String(lastServerMembershipCampusId || profile?.campusId || '').trim();
  if (!ownCid || ownCid === 'all') return true;
  const recCid = String(item?.campusId || '').trim();
  if (!recCid) return false;
  if (recCid === ownCid || recCid.toLowerCase() === ownCid.toLowerCase()) return true;
  const delegated = Array.isArray(lastServerMembershipDelegatedCampusIds)
    ? lastServerMembershipDelegatedCampusIds
    : Array.isArray(profile?.delegatedCampusIds)
    ? profile.delegatedCampusIds
    : [];
  if (delegated.some((d: any) => String(d || '').trim().toLowerCase() === recCid.toLowerCase())) return true;
  const allowedSet = getAllowedCampusIdsForCurrentUser(campusesList, lastServerMembershipCampusId);
  if (allowedSet && isRecordInAllowedCampuses(item, allowedSet, campusesList)) return true;
  return false;
}

function getAllowedCampusIdsForCurrentUser(
  campusesList: any[] = [],
  campusOverride?: string | null
): Set<string> | null {
  const profile: any = getVerifiedProfile();
  if (!profile || isClientAdminProfile(profile)) return null;
  const ownCid = String(campusOverride || lastServerMembershipCampusId || profile.campusId || '').trim();
  if (!ownCid || ownCid === 'all') return null;

  const delegatedSource = Array.isArray(lastServerMembershipDelegatedCampusIds)
    ? lastServerMembershipDelegatedCampusIds
    : Array.isArray(profile.delegatedCampusIds)
    ? profile.delegatedCampusIds
    : [];
  const rawAllowed = [
    ownCid,
    ...delegatedSource.map((c: any) => String(c || '').trim()).filter(Boolean),
  ].filter((c) => Boolean(c) && c !== 'all');

  const allowedSet = new Set<string>();
  const list = Array.isArray(campusesList) ? campusesList : [];
  for (const raw of rawAllowed) {
    const low = raw.toLowerCase();
    allowedSet.add(raw);
    allowedSet.add(low);
    if (list.length > 0) {
      const canon = resolveCanonicalCampusId(raw, list);
      if (canon) {
        allowedSet.add(canon);
        allowedSet.add(canon.toLowerCase());
      }
      for (const c of list) {
        if (!c) continue;
        const cId = String(c.id || '').trim();
        const cCode = String(c.code || '').trim();
        const cName = String(c.name || '').trim();
        if (
          (cId && (cId.toLowerCase() === low || (canon && cId.toLowerCase() === canon.toLowerCase()))) ||
          (cCode && cCode.toLowerCase() === low) ||
          (cName && cName.toLowerCase() === low)
        ) {
          if (cId) {
            allowedSet.add(cId);
            allowedSet.add(cId.toLowerCase());
          }
          if (cCode) {
            allowedSet.add(cCode);
            allowedSet.add(cCode.toLowerCase());
          }
          if (cName) {
            allowedSet.add(cName.toLowerCase());
          }
        }
      }
    }
  }
  return allowedSet;
}

function isCampusInAllowedSet(campus: any, allowedSet: Set<string> | null): boolean {
  if (!allowedSet) return true;
  if (!campus) return false;
  const id = String(campus.id || '').trim();
  const code = String(campus.code || '').trim();
  const name = String(campus.name || '').trim();
  return (
    (Boolean(id) && (allowedSet.has(id) || allowedSet.has(id.toLowerCase()))) ||
    (Boolean(code) && (allowedSet.has(code) || allowedSet.has(code.toLowerCase()))) ||
    (Boolean(name) && allowedSet.has(name.toLowerCase()))
  );
}

function isRecordInAllowedCampuses(
  item: any,
  allowedSet: Set<string> | null,
  campusesList: any[] = []
): boolean {
  if (!allowedSet) return true;
  if (!item) return false;
  const rawCid = String(item.campusId || '').trim();
  if (!rawCid) return false;
  if (allowedSet.has(rawCid) || allowedSet.has(rawCid.toLowerCase())) return true;
  if (campusesList.length > 0) {
    const canon = resolveCanonicalCampusId(rawCid, campusesList);
    if (canon && (allowedSet.has(canon) || allowedSet.has(canon.toLowerCase()))) return true;
  }
  return false;
}

function formatCampusSyncScopeLabel(campusesList: any[], isBranchLocked: boolean): string {
  if (!isBranchLocked) {
    return `${campusesList.length} ${campusesList.length === 1 ? 'campus' : 'campuses'}`;
  }
  const profile: any = getVerifiedProfile();
  const first = campusesList[0];
  return (
    first?.name ||
    first?.code ||
    profile?.campusName ||
    lastServerMembershipCampusId ||
    profile?.campusId ||
    'assigned campus'
  );
}

async function fetchAndCacheServerMembershipScope(): Promise<{
  clientId?: string;
  campusId?: string;
  delegatedCampusIds?: string[];
}> {
  if (!auth.currentUser) return {};
  try {
    const srvMemberSnap = await getDoc(doc(db, 'memberships', auth.currentUser.uid));
    if (!srvMemberSnap.exists()) return {};
    const srvMember = srvMemberSnap.data() as any;
    const srvClientId = srvMember?.clientId ? String(srvMember.clientId).trim() : undefined;
    const srvCampusId = srvMember?.campusId ? String(srvMember.campusId).trim() : undefined;
    const srvDelegated = Array.isArray(srvMember?.delegatedCampusIds)
      ? srvMember.delegatedCampusIds.map((c: any) => String(c || '').trim()).filter(Boolean)
      : undefined;
    if (srvClientId) lastServerMembershipClientId = srvClientId;
    if (srvCampusId) lastServerMembershipCampusId = srvCampusId;
    if (srvDelegated) lastServerMembershipDelegatedCampusIds = srvDelegated;
    return {
      clientId: srvClientId,
      campusId: srvCampusId,
      delegatedCampusIds: srvDelegated,
    };
  } catch {
    return {};
  }
}

function schedulePermissionRecovery(sourceLabel: string, err: any) {
  const msg = String(err?.code || err?.message || '').toLowerCase();
  if (!msg.includes('permission-denied') && !msg.includes('insufficient permissions')) {
    return;
  }
  const now = Date.now();
  if (permRetryAttempts >= 3 || now - lastPermRetryAt < 4000) return;
  permRetryAttempts += 1;
  lastPermRetryAt = now;
  console.warn(`[CloudSync] Recovering from ${sourceLabel} permission notice (attempt ${permRetryAttempts})...`);
  setTimeout(async () => {
    if (!auth.currentUser) return;
    try {
      await auth.currentUser.getIdToken(true);
    } catch {}
    void startCrossBrowserRealtimeSync();
  }, 1000);
}

function getRecordSigKey(orgId: string, collectionName: string, id: string): string {
  return `${orgId}:${collectionName}:${id}`;
}

function seedRecordSyncSigs(orgId: string, collectionName: string, items: any[] = []) {
  for (const item of items) {
    if (item?.id) {
      const normalized = { ...item, clientId: orgId };
      lastSyncedRecordSigs.set(
        getRecordSigKey(orgId, collectionName, String(item.id)),
        computeRecordSyncSignature(normalized)
      );
    }
  }
}

function isPermissionDeniedError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code.includes('permission-denied') || msg.includes('permission-denied') || msg.includes('insufficient permissions');
}

function formatSyncErrorMessage(err: any, fallback: string): string {
  const raw = String(err?.message || err?.code || '').trim();
  if (!raw) return fallback;
  const jsonIdx = raw.indexOf('{');
  if (jsonIdx !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonIdx));
      if (parsed && typeof parsed.error === 'string') {
        return parsed.error;
      }
    } catch {}
  }
  return raw;
}

function isImmutableFinalizedVoucherStatus(status: any): boolean {
  const s = String(status || '').trim();
  return s === 'Posted' || s === 'Approved' || s === 'Rejected';
}

async function commitBatchedSetOpsResilient(
  ops: Array<{ ref: any; data: any }>,
  onCommitted?: (op: { ref: any; data: any }) => void
): Promise<{ committed: number; denied: number }> {
  if (!ops || ops.length === 0) return { committed: 0, denied: 0 };
  const CHUNK_SIZE = 400;
  let committed = 0;
  let denied = 0;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      for (const op of chunk) {
        batch.set(op.ref, op.data, { merge: true });
      }
      await batch.commit();
      committed += chunk.length;
      if (onCommitted) {
        for (const op of chunk) onCommitted(op);
      }
    } catch (batchErr: any) {
      if (!isPermissionDeniedError(batchErr) || chunk.length === 1) {
        if (isPermissionDeniedError(batchErr)) {
          for (const op of chunk) {
            console.warn(
              `[CloudSync] Denied write ${op?.ref?.path || 'unknown'} (status=${op?.data?.status || '-'}, campus=${op?.data?.campusId || '-'}):`,
              batchErr?.code || batchErr?.message
            );
          }
          denied += chunk.length;
          continue;
        }
        throw batchErr;
      }
      // Fall back to individual writes so one rejected/immutable record never blocks valid vouchers or petty cash.
      for (const op of chunk) {
        try {
          await setDoc(op.ref, op.data, { merge: true });
          committed += 1;
          onCommitted?.(op);
        } catch (itemErr: any) {
          if (isPermissionDeniedError(itemErr)) {
            console.warn(
              `[CloudSync] Denied write ${op?.ref?.path || 'unknown'} (status=${op?.data?.status || '-'}, campus=${op?.data?.campusId || '-'}):`,
              itemErr?.code || itemErr?.message
            );
            denied += 1;
          } else {
            throw itemErr;
          }
        }
      }
    }
  }
  return { committed, denied };
}

async function bumpLiveStateHeartbeat(orgId: string, reason: string): Promise<string> {
  const nowIso = new Date().toISOString();
  lastOwnWriteStamp = Date.now();
  try {
    const profile = getVerifiedProfile();
    await updateDoc(doc(db, 'organizations', orgId, 'snapshots', 'live_state'), {
      clientId: orgId,
      updatedAt: nowIso,
      updatedBy: profile?.username || profile?.email || 'authenticated_user',
      lastEntityChange: reason,
    });
    lastAppliedCloudUpdatedAt = nowIso;
  } catch (err: any) {
    console.warn(`[CloudSync] Heartbeat update skipped (${orgId}):`, err?.code || err?.message);
  }
  return nowIso;
}

// ============================================================================
// NATIVE INDEXEDDB NAMESPACED OFFLINE CACHE & OUTBOX
// ============================================================================
const IDB_NAME = 'AplusMultiTenantOfflineDB_v2';
const IDB_VERSION = 2;
const IDB_STORE_SNAPSHOTS = 'tenant_snapshots';
const IDB_STORE_OUTBOX = 'offline_outbox';

function openOfflineIndexedDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE_SNAPSHOTS)) {
          database.createObjectStore(IDB_STORE_SNAPSHOTS, { keyPath: 'key' });
        }
        if (!database.objectStoreNames.contains(IDB_STORE_OUTBOX)) {
          database.createObjectStore(IDB_STORE_OUTBOX, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function getTenantStorageKey(): string {
  const profile = getVerifiedProfile();
  const userId = profile?.id || 'anon';
  const clientId = profile?.clientId || 'client-aplus';
  return `tenant_cache_${userId}_${clientId}`;
}

export async function saveSnapshotToIndexedDB(
  state: any,
  pendingCloudSync: boolean
): Promise<void> {
  const idb = await openOfflineIndexedDB();
  if (!idb) return;
  const key = getTenantStorageKey();
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE_SNAPSHOTS, 'readwrite');
      const store = tx.objectStore(IDB_STORE_SNAPSHOTS);
      store.put({
        key,
        updatedAt: new Date().toISOString(),
        pendingCloudSync,
        state: JSON.parse(JSON.stringify(state ?? {})),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadSnapshotFromIndexedDB(): Promise<{
  state: any;
  pendingCloudSync: boolean;
  updatedAt?: string;
} | null> {
  const idb = await openOfflineIndexedDB();
  if (!idb) return null;
  const key = getTenantStorageKey();
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE_SNAPSHOTS, 'readonly');
      const store = tx.objectStore(IDB_STORE_SNAPSHOTS);
      const req = store.get(key);
      req.onsuccess = () => {
        if (req.result && req.result.state) {
          resolve({
            state: req.result.state,
            pendingCloudSync: Boolean(req.result.pendingCloudSync),
            updatedAt: req.result.updatedAt,
          });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

// Queue an operation in the offline outbox
async function queueOfflineOperation(op: {
  action: 'saveVoucher' | 'deleteVoucher' | 'savePettyCash' | 'deletePettyCash' | 'saveCampus' | 'deleteCampus';
  clientId: string;
  targetId: string;
  path: string;
  payload?: any;
  expectedRevision?: number;
}): Promise<void> {
  const idb = await openOfflineIndexedDB();
  if (!idb) return;
  const id = `op_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE_OUTBOX, 'readwrite');
      const store = tx.objectStore(IDB_STORE_OUTBOX);
      store.put({
        id,
        ...op,
        createdAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// Drain offline outbox when connection is restored
async function drainOfflineOutbox(): Promise<number> {
  const idb = await openOfflineIndexedDB();
  if (!idb) return 0;

  const ops = await new Promise<any[]>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE_OUTBOX, 'readonly');
      const req = tx.objectStore(IDB_STORE_OUTBOX).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });

  if (ops.length === 0) return 0;

  const deleteOutboxItem = (id: string) =>
    new Promise<void>((resolve) => {
      try {
        const delTx = idb.transaction(IDB_STORE_OUTBOX, 'readwrite');
        delTx.objectStore(IDB_STORE_OUTBOX).delete(id);
        delTx.oncomplete = () => resolve();
        delTx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });

  notify({
    status: 'synchronizing',
    message: `Synchronizing ${ops.length} queued offline operations to Cloud...`,
  });

  let drained = 0;
  for (const op of ops) {
    try {
      if (op.action === 'saveVoucher' || op.action === 'savePettyCash' || op.action === 'saveCampus') {
        await setDoc(doc(db, op.path), op.payload, { merge: true });
      } else if (op.action === 'deleteVoucher' || op.action === 'deletePettyCash' || op.action === 'deleteCampus') {
        await deleteDoc(doc(db, op.path));
      }
      await deleteOutboxItem(op.id);
      drained += 1;
    } catch (e: any) {
      if (isPermissionDeniedError(e)) {
        // Permanently rejected by security rules — drop so outbox never loops infinitely on every 1s tick.
        console.warn('Dropping permanently denied outbox item:', op.id, e?.message);
        await deleteOutboxItem(op.id);
      } else {
        console.warn('Failed draining outbox item:', op.id, e);
      }
    }
  }
  return drained;
}

const RECENT_LOCAL_WRITE_GRACE_MS = 15000;

function isRecentlyModifiedLocalRecord(rec: any, nowMs: number): boolean {
  const tsRaw = rec?.updatedAt || rec?.createdAt;
  if (!tsRaw) return false;
  const parsed = Date.parse(String(tsRaw));
  return (
    Number.isFinite(parsed) &&
    parsed > 0 &&
    nowMs - parsed >= 0 &&
    nowMs - parsed < RECENT_LOCAL_WRITE_GRACE_MS
  );
}

async function getPendingOutboxTargetIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  const idb = await openOfflineIndexedDB();
  if (!idb) return ids;
  const ops = await new Promise<any[]>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE_OUTBOX, 'readonly');
      const req = tx.objectStore(IDB_STORE_OUTBOX).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
  for (const op of ops) {
    if (
      op?.action === 'saveVoucher' ||
      op?.action === 'savePettyCash' ||
      op?.action === 'saveCampus'
    ) {
      const rawId = String(op?.targetId || op?.payload?.id || '').trim();
      if (rawId) {
        ids.add(rawId);
        const safeId = sanitizeFirestoreDocId(rawId);
        if (safeId) ids.add(safeId);
      }
    }
  }
  return ids;
}

function recomputeCampusPettyBalances(
  campuses: any[],
  pettyCash: any[],
  fallbackClientId?: string,
  resetEmptyToFloat = false
): any[] {
  if (!Array.isArray(campuses) || campuses.length === 0) return campuses || [];
  const slipsByCampus = new Map<string, any[]>();
  for (const p of Array.isArray(pettyCash) ? pettyCash : []) {
    if (!p?.campusId) continue;
    const canonCid = resolveCanonicalCampusId(String(p.campusId), campuses);
    const key = String(canonCid || p.campusId);
    const list = slipsByCampus.get(key);
    if (list) list.push(p);
    else slipsByCampus.set(key, [p]);
  }
  return campuses.map((c: any) => {
    const cid = String(c?.id || '');
    const campusSlips = slipsByCampus.get(cid) || [];
    const baseFloat = Number(c?.pettyCashFloat) || 50000;
    const nextClientId = c?.clientId || fallbackClientId;
    if (campusSlips.length === 0) {
      if (!resetEmptyToFloat) {
        return nextClientId ? { ...c, clientId: nextClientId } : c;
      }
      return {
        ...c,
        ...(nextClientId ? { clientId: nextClientId } : {}),
        currentPettyCash: baseFloat,
      };
    }
    const disb = campusSlips
      .filter((p) => p.type === 'Disbursement')
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const repl = campusSlips
      .filter((p) => p.type === 'Replenishment')
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
    return {
      ...c,
      ...(nextClientId ? { clientId: nextClientId } : {}),
      currentPettyCash: baseFloat + repl - disb,
    };
  });
}

let currentStats: CloudSyncStats = {
  lastSyncedAt: null,
  lastCloudLoadAt: null,
  autoSyncActive: true,
  autoSyncIntervalMs: 1000,
  status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting',
  message: 'Connecting to Cloud Datastore...',
  offlinePendingCount: 0,
  indexedDbCached: true,
};

function notify(partial: Partial<CloudSyncStats>) {
  const profile = getVerifiedProfile();
  currentStats = {
    ...currentStats,
    activeTenant: profile?.clientId || 'Aplus Network',
    activeCampus: profile?.campusId || 'Central Administration',
    authenticatedUser: profile?.name || profile?.email || 'Authenticated User',
    autoSyncActive: autoSyncEnabled,
    autoSyncIntervalMs: 1000,
    ...partial,
  };
  listeners.forEach((fn) => fn(currentStats));
}

async function hasPendingOutboxOps(): Promise<boolean> {
  const idb = await openOfflineIndexedDB();
  if (!idb) return false;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE_OUTBOX, 'readonly');
      const req = tx.objectStore(IDB_STORE_OUTBOX).count();
      req.onsuccess = () => resolve((req.result || 0) > 0);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function getCombinedSyncSnapshot(): SyncFingerprintInput | null {
  if (typeof window === 'undefined') return null;
  const engineState = window.__APLUS_GET_CURRENT_STATE__?.();
  if (!engineState) return null;
  return {
    ...engineState,
    schoolClients: getStoredSchoolClients(),
  };
}

function broadcastLocalStateUpdate(state: any) {
  try {
    instantBroadcastChannel?.postMessage({
      type: 'STATE_SYNCED',
      updatedAt: new Date().toISOString(),
      voucherCount: state?.transactions?.length || 0,
      campusCount: state?.campuses?.length || 0,
    });
  } catch {}
}

export function subscribeCloudSync(fn: Listener) {
  listeners.add(fn);
  fn(currentStats);
  return () => {
    listeners.delete(fn);
  };
}

function sanitizeForFirestore<T>(obj: T): T {
  return JSON.parse(
    JSON.stringify(obj ?? {}, (key, value) =>
      /^(password|passwordHash|dynamicToken|idToken|refreshToken)$/i.test(key) ? undefined : value
    )
  );
}

function getEffectiveClientId(entity?: any): string {
  const explicitOrg = entity?.clientId ? String(entity.clientId).trim() : '';
  if (entity?.campusId && typeof window !== 'undefined') {
    try {
      const campuses = window.__APLUS_GET_CURRENT_STATE__?.()?.campuses;
      if (Array.isArray(campuses) && campuses.length > 0) {
        const canonCid = resolveCanonicalCampusId(String(entity.campusId), campuses);
        const matchedCampus = campuses.find(
          (c: any) => String(c?.id) === String(canonCid) || String(c?.id) === String(entity.campusId)
        );
        const campusOrg = matchedCampus?.clientId ? String(matchedCampus.clientId).trim() : '';
        if (campusOrg && (!explicitOrg || (explicitOrg === 'client-aplus' && campusOrg !== 'client-aplus'))) {
          return campusOrg;
        }
      }
    } catch {}
  }
  if (explicitOrg) return explicitOrg;
  const profile = getVerifiedProfile();
  if (profile?.clientId) return String(profile.clientId);
  return 'client-aplus';
}

function resolveEntityClientIdFromState(
  stateKey: 'campuses' | 'transactions' | 'pettyCashTransactions',
  entityId: string
): string {
  if (typeof window !== 'undefined' && entityId) {
    try {
      const list = window.__APLUS_GET_CURRENT_STATE__?.()?.[stateKey];
      if (Array.isArray(list)) {
        const found = list.find((item: any) => String(item?.id) === String(entityId));
        if (found) return getEffectiveClientId(found);
      }
    } catch {}
  }
  return getEffectiveClientId();
}

// ============================================================================
// MAIN CLOUD SYNC INITIALIZATION & REALTIME ENGINE
// ============================================================================
export function initFirebaseCloudSync() {
  window.__APLUS_CLOUD_SYNC__ = {
    // 1. Campus Sync (Tenant-Scoped: organizations/{clientId}/campuses/{campusId})
    async syncCampus(campus: any) {
      if (!campus?.id) return;
      const clientId = getEffectiveClientId(campus);
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

      const path = `organizations/${clientId}/campuses/${String(campus.id)}`;
      const payload = {
        ...sanitizeForFirestore(campus),
        clientId,
        revision: (Number(campus.revision) || 0) + 1,
        updatedAt: new Date().toISOString(),
      };

      if (!isOnline) {
        await queueOfflineOperation({
          action: 'saveCampus',
          clientId,
          targetId: String(campus.id),
          path,
          payload,
        });
        notify({
          status: 'saved_locally_pending',
          message: `Saved locally—pending synchronization (Campus: ${campus.name})`,
        });
        return;
      }

      try {
        notify({ status: 'synchronizing', message: `Synchronizing campus ${campus.name}...` });
        await setDoc(doc(db, path), payload, { merge: true });
        lastSyncedRecordSigs.set(
          getRecordSigKey(clientId, 'campuses', String(campus.id)),
          computeRecordSyncSignature(payload)
        );
        const bumpedAt = await bumpLiveStateHeartbeat(clientId, `campus:${campus.id}`);
        notify({
          status: 'saved_to_cloud',
          lastSyncedAt: bumpedAt,
          message: `Saved to cloud (Campus ${campus.code || campus.name})`,
        });
      } catch (err: any) {
        console.error('Campus sync failure:', err);
        notify({
          status: 'sync_failed',
          message: `Synchronization failed: ${err.message || 'Check Firestore permissions'}`,
        });
      }
    },

    async deleteCampus(campusId: string) {
      if (!campusId) return;
      const idStr = String(campusId);
      const clientId = resolveEntityClientIdFromState('campuses', idStr);
      const path = `organizations/${clientId}/campuses/${idStr}`;
      const trashPath = `organizations/${clientId}/trash/${idStr}`;
      activeTrashIds.add(idStr);

      try {
        await setDoc(doc(db, trashPath), {
          id: idStr,
          collection: 'campuses',
          deletedAt: new Date().toISOString(),
        });
        await deleteDoc(doc(db, path));
        lastSyncedRecordSigs.delete(getRecordSigKey(clientId, 'campuses', idStr));
        const bumpedAt = await bumpLiveStateHeartbeat(clientId, `delete_campus:${idStr}`);
        notify({
          status: 'saved_to_cloud',
          lastSyncedAt: bumpedAt,
          message: 'Campus removed and archived to trash in cloud',
        });
      } catch (err: any) {
        console.warn('Campus delete sync notice:', err?.message);
        notify({
          status: 'sync_failed',
          message: `Campus delete failed: ${formatSyncErrorMessage(err, 'Permission or network error')}`,
        });
      }
    },

    // 2. Voucher Sync (Tenant-Scoped: organizations/{clientId}/vouchers/{voucherId})
    async syncVoucher(voucher: any) {
      if (!voucher?.id) return;
      const clientId = getEffectiveClientId(voucher);
      const docId = sanitizeFirestoreDocId(voucher.id);
      if (!docId) return;
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

      const path = `organizations/${clientId}/vouchers/${docId}`;
      const incomingRev = Number(voucher.revision) || 0;
      const nowIso = new Date().toISOString();
      const basePayload = {
        ...sanitizeForFirestore(voucher),
        id: docId,
        clientId,
        revision: incomingRev || 1,
        updatedAt: voucher.updatedAt || nowIso,
      };

      if (!isOnline) {
        const offlinePayload = {
          ...basePayload,
          ...(auth.currentUser?.uid && !voucher.createdByUid ? { createdByUid: auth.currentUser.uid } : {}),
        };
        await queueOfflineOperation({
          action: 'saveVoucher',
          clientId,
          targetId: docId,
          path,
          payload: offlinePayload,
          expectedRevision: incomingRev || undefined,
        });
        notify({
          status: 'saved_locally_pending',
          message: `Saved locally—pending synchronization (Voucher #${voucher.voucherNo || docId})`,
        });
        return;
      }

      const writeOnce = async () => {
        // Check existing doc so we never overwrite another user's createdByUid or clobber a newer remote revision
        let existsInCloud = false;
        try {
          const existingSnap = await getDoc(doc(db, path));
          existsInCloud = existingSnap.exists();
          if (existsInCloud) {
            const remoteData = existingSnap.data() || {};
            const remoteRev = Number(remoteData.revision) || 0;
            if (incomingRev > 0 && remoteRev > incomingRev) {
              notify({
                status: 'conflict',
                conflictDetails: `Voucher was edited on another terminal (cloud revision: ${remoteRev}, your revision: ${incomingRev}). Review required.`,
                message: 'Conflict—review required before saving',
              });
              return false;
            }
          }
        } catch (readErr: any) {
          if (isPermissionDeniedError(readErr)) throw readErr;
        }

        const payload = {
          ...basePayload,
          ...(!existsInCloud && auth.currentUser?.uid && !voucher.createdByUid
            ? { createdByUid: auth.currentUser.uid }
            : {}),
        };
        await setDoc(doc(db, path), payload, { merge: true });
        lastSyncedRecordSigs.set(
          getRecordSigKey(clientId, 'vouchers', docId),
          computeRecordSyncSignature({ ...voucher, id: docId, clientId })
        );
        const bumpedAt = await bumpLiveStateHeartbeat(clientId, `voucher:${docId}`);
        notify({
          status: 'saved_to_cloud',
          lastSyncedAt: bumpedAt,
          message: `Saved to cloud (Voucher ${voucher.voucherNo || docId})`,
        });
        return true;
      };

      try {
        notify({ status: 'synchronizing', message: `Synchronizing voucher ${voucher.voucherNo || docId}...` });
        await writeOnce();
      } catch (err: any) {
        if (isPermissionDeniedError(err) && auth.currentUser) {
          try {
            await auth.currentUser.getIdToken(true);
            await writeOnce();
            return;
          } catch (retryErr: any) {
            console.error('Voucher sync failure after token refresh:', retryErr);
            notify({
              status: 'sync_failed',
              message: `Voucher sync denied (${voucher.voucherNo || docId}): ${formatSyncErrorMessage(retryErr, 'Check campus access or approval status')}`,
            });
            return;
          }
        }
        console.error('Voucher sync failure:', err);
        await queueOfflineOperation({
          action: 'saveVoucher',
          clientId,
          targetId: docId,
          path,
          payload: {
            ...basePayload,
            ...(auth.currentUser?.uid && !voucher.createdByUid ? { createdByUid: auth.currentUser.uid } : {}),
          },
          expectedRevision: incomingRev || undefined,
        }).catch(() => {});
        notify({
          status: 'saved_locally_pending',
          message: `Queued for retry: Voucher ${voucher.voucherNo || docId} (${formatSyncErrorMessage(err, 'Cloud write failed')})`,
        });
      }
    },

    async syncVouchersBatch(vouchers: any[]) {
      const valid = (vouchers || []).filter((v) => v?.id && sanitizeFirestoreDocId(v.id));
      if (valid.length === 0) return;
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      const nowIso = new Date().toISOString();

      if (!isOnline) {
        for (const v of valid) {
          const docId = sanitizeFirestoreDocId(v.id);
          const clientId = getEffectiveClientId(v);
          const path = `organizations/${clientId}/vouchers/${docId}`;
          await queueOfflineOperation({
            action: 'saveVoucher',
            clientId,
            targetId: docId,
            path,
            payload: {
              ...sanitizeForFirestore(v),
              id: docId,
              clientId,
              ...(auth.currentUser?.uid && !v.createdByUid ? { createdByUid: auth.currentUser.uid } : {}),
              revision: Number(v.revision) || 1,
              updatedAt: v.updatedAt || nowIso,
            },
            expectedRevision: v.revision,
          });
        }
        notify({
          status: 'saved_locally_pending',
          message: `Saved ${valid.length} imported vouchers locally—pending synchronization`,
        });
        return;
      }

      try {
        notify({ status: 'synchronizing', message: `Batch syncing ${valid.length} vouchers to Cloud...` });
        const ops = valid.map((v) => {
          const docId = sanitizeFirestoreDocId(v.id);
          const clientId = getEffectiveClientId(v);
          return {
            ref: doc(db, `organizations/${clientId}/vouchers`, docId),
            data: {
              ...sanitizeForFirestore(v),
              id: docId,
              clientId,
              ...(auth.currentUser?.uid && !v.createdByUid ? { createdByUid: auth.currentUser.uid } : {}),
              revision: Number(v.revision) || 1,
              updatedAt: v.updatedAt || nowIso,
            },
            sigKey: getRecordSigKey(clientId, 'vouchers', docId),
            sig: computeRecordSyncSignature({ ...v, id: docId, clientId }),
            orgId: clientId,
          };
        });
        const touchedOrgs = new Set<string>();
        const result = await commitBatchedSetOpsResilient(ops, (op: any) => {
          if (op?.orgId) touchedOrgs.add(op.orgId);
          if (op?.sigKey && op?.sig) {
            lastSyncedRecordSigs.set(op.sigKey, op.sig);
          }
        });
        if (touchedOrgs.size > 0) {
          await Promise.all(
            Array.from(touchedOrgs).map((oid) => bumpLiveStateHeartbeat(oid, `vouchers_batch:${result.committed}`))
          );
        }
        if (result.denied > 0) {
          notify({
            status: 'sync_failed',
            lastSyncedAt: nowIso,
            message: `Synced ${result.committed} voucher(s); ${result.denied} rejected by Firestore rules`,
          });
          return;
        }
        notify({
          status: 'saved_to_cloud',
          lastSyncedAt: nowIso,
          message: `Saved ${result.committed} vouchers to cloud`,
        });
      } catch (err: any) {
        console.error('Batch voucher sync failure:', err);
        notify({
          status: 'sync_failed',
          message: `Batch sync failed: ${err?.message || 'Cloud write rejected'}`,
        });
      }
    },

    async deleteVoucher(voucherId: string) {
      if (!voucherId) return;
      const rawIdStr = String(voucherId).trim();
      if (!rawIdStr) return;
      const docId = sanitizeFirestoreDocId(rawIdStr) || rawIdStr;
      const clientId = resolveEntityClientIdFromState('transactions', rawIdStr);
      const path = `organizations/${clientId}/vouchers/${docId}`;
      const trashPath = `organizations/${clientId}/trash/${docId}`;
      const profile = getVerifiedProfile();
      const isAdmin = isClientAdminProfile(profile);
      const nowIso = new Date().toISOString();
      const deletedBy = profile?.username || profile?.email || auth.currentUser?.email || 'authenticated_user';

      addPersistentTrashIds([rawIdStr, docId], clientId);
      lastSyncedRecordSigs.delete(getRecordSigKey(clientId, 'vouchers', rawIdStr));
      lastSyncedRecordSigs.delete(getRecordSigKey(clientId, 'vouchers', docId));

      try {
        if (isAdmin) {
          try {
            await setDoc(doc(db, trashPath), {
              id: docId,
              originalId: rawIdStr,
              collection: 'vouchers',
              clientId,
              deletedAt: nowIso,
              deletedBy,
            });
          } catch (trashErr: any) {
            console.warn('Voucher trash record notice:', trashErr?.message);
          }
        }
        await deleteDoc(doc(db, path));
        if (rawIdStr !== docId) {
          await deleteDoc(doc(db, `organizations/${clientId}/vouchers/${rawIdStr}`)).catch(() => {});
        }
        const bumpedAt = await bumpLiveStateHeartbeat(clientId, `delete_voucher:${docId}`);
        notify({
          status: 'saved_to_cloud',
          lastSyncedAt: bumpedAt,
          message: `Voucher archived to trash in cloud datastore`,
        });
      } catch (err: any) {
        console.warn('Voucher delete sync notice:', err?.message);
        notify({
          status: 'sync_failed',
          message: `Voucher delete failed: ${formatSyncErrorMessage(err, 'Permission or network error')}`,
        });
      }
    },

    // 3. Petty Cash Sync (Tenant-Scoped: organizations/{clientId}/petty_cash/{id})
    async syncPettyCash(pettyCash: any) {
      if (!pettyCash?.id) return;
      const clientId = getEffectiveClientId(pettyCash);
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

      const docId = sanitizeFirestoreDocId(pettyCash.id);
      if (!docId || isRecordTrashed(pettyCash, docId)) return;
      const path = `organizations/${clientId}/petty_cash/${docId}`;
      const nowIso = new Date().toISOString();
      const payload = {
        ...sanitizeForFirestore(pettyCash),
        id: docId,
        clientId,
        revision: (Number(pettyCash.revision) || 0) + 1,
        updatedAt: pettyCash.updatedAt || nowIso,
      };

      if (!isOnline) {
        await queueOfflineOperation({
          action: 'savePettyCash',
          clientId,
          targetId: docId,
          path,
          payload,
        });
        notify({
          status: 'saved_locally_pending',
          message: `Saved locally—pending synchronization (Petty cash ${pettyCash.voucherNo || docId})`,
        });
        return;
      }

      const writeOnce = async () => {
        await setDoc(doc(db, path), payload, { merge: true });
        lastSyncedRecordSigs.set(
          getRecordSigKey(clientId, 'petty_cash', docId),
          computeRecordSyncSignature({ ...pettyCash, id: docId, clientId })
        );
        const bumpedAt = await bumpLiveStateHeartbeat(clientId, `petty_cash:${docId}`);
        notify({
          status: 'saved_to_cloud',
          lastSyncedAt: bumpedAt,
          message: `Saved to cloud (Petty cash ${pettyCash.voucherNo || docId})`,
        });
      };

      try {
        notify({ status: 'synchronizing', message: `Synchronizing petty cash ${pettyCash.voucherNo || docId}...` });
        await writeOnce();
      } catch (err: any) {
        if (isPermissionDeniedError(err) && auth.currentUser) {
          try {
            await auth.currentUser.getIdToken(true);
            await writeOnce();
            return;
          } catch (retryErr: any) {
            console.error('Petty cash sync failure after token refresh:', retryErr);
            notify({
              status: 'sync_failed',
              message: `Petty cash sync denied (${pettyCash.voucherNo || docId}): ${formatSyncErrorMessage(retryErr, 'Check campus access')}`,
            });
            return;
          }
        }
        console.error('Petty cash sync failure:', err);
        await queueOfflineOperation({
          action: 'savePettyCash',
          clientId,
          targetId: docId,
          path,
          payload,
        }).catch(() => {});
        notify({
          status: 'saved_locally_pending',
          message: `Queued for retry: Petty cash ${pettyCash.voucherNo || docId} (${formatSyncErrorMessage(err, 'Cloud write failed')})`,
        });
      }
    },

    async syncPettyCashBatch(items: any[]) {
      const valid = (items || []).filter((p) => {
        const docId = sanitizeFirestoreDocId(p?.id);
        return Boolean(p?.id && docId && !isRecordTrashed(p, docId));
      });
      if (valid.length === 0) return;
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      const nowIso = new Date().toISOString();

      if (!isOnline) {
        for (const p of valid) {
          const docId = sanitizeFirestoreDocId(p.id);
          const clientId = getEffectiveClientId(p);
          const path = `organizations/${clientId}/petty_cash/${docId}`;
          await queueOfflineOperation({
            action: 'savePettyCash',
            clientId,
            targetId: docId,
            path,
            payload: { ...sanitizeForFirestore(p), id: docId, clientId, revision: (Number(p.revision) || 0) + 1, updatedAt: p.updatedAt || nowIso },
          });
        }
        notify({
          status: 'saved_locally_pending',
          message: `Saved ${valid.length} petty cash entries locally—pending synchronization`,
        });
        return;
      }

      const runBatch = async () => {
        const ops = valid.map((p) => {
          const docId = sanitizeFirestoreDocId(p.id);
          const clientId = getEffectiveClientId(p);
          return {
            ref: doc(db, `organizations/${clientId}/petty_cash`, docId),
            data: {
              ...sanitizeForFirestore(p),
              id: docId,
              clientId,
              revision: Number(p.revision) || 1,
              updatedAt: p.updatedAt || nowIso,
            },
            sigKey: getRecordSigKey(clientId, 'petty_cash', docId),
            sig: computeRecordSyncSignature({ ...p, id: docId, clientId }),
            orgId: clientId,
          };
        });
        const touchedOrgs = new Set<string>();
        const result = await commitBatchedSetOpsResilient(ops, (op: any) => {
          if (op?.orgId) touchedOrgs.add(op.orgId);
          if (op?.sigKey && op?.sig) {
            lastSyncedRecordSigs.set(op.sigKey, op.sig);
          }
        });
        if (touchedOrgs.size > 0) {
          await Promise.all(Array.from(touchedOrgs).map((oid) => bumpLiveStateHeartbeat(oid, `petty_batch:${result.committed}`)));
        }
        if (result.denied > 0) {
          notify({
            status: 'sync_failed',
            lastSyncedAt: nowIso,
            message: `Synced ${result.committed} petty cash slip(s); ${result.denied} rejected by Firestore rules`,
          });
          return;
        }
        notify({
          status: 'saved_to_cloud',
          lastSyncedAt: nowIso,
          message: `Saved ${result.committed} petty cash slips to cloud`,
        });
      };

      try {
        notify({ status: 'synchronizing', message: `Batch syncing ${valid.length} petty cash entries to Cloud...` });
        await runBatch();
      } catch (err: any) {
        if (isPermissionDeniedError(err) && auth.currentUser) {
          try {
            await auth.currentUser.getIdToken(true);
            await runBatch();
            return;
          } catch {}
        }
        console.error('Batch petty cash sync failure:', err);
        for (const p of valid) {
          const docId = sanitizeFirestoreDocId(p.id);
          const clientId = getEffectiveClientId(p);
          await queueOfflineOperation({
            action: 'savePettyCash',
            clientId,
            targetId: docId,
            path: `organizations/${clientId}/petty_cash/${docId}`,
            payload: { ...sanitizeForFirestore(p), id: docId, clientId, revision: Number(p.revision) || 1, updatedAt: p.updatedAt || nowIso },
          }).catch(() => {});
        }
        notify({
          status: 'saved_locally_pending',
          message: `Batch sync queued for retry: ${err?.message || 'Write rejected'}`,
        });
      }
    },

    async deletePettyCash(pettyCashId: string, recordHint?: any) {
      if (!pettyCashId) return;
      const rawIdStr = String(pettyCashId).trim();
      if (!rawIdStr) return;
      const docId = sanitizeFirestoreDocId(rawIdStr) || rawIdStr;
      const clientId = recordHint
        ? getEffectiveClientId(recordHint)
        : resolveEntityClientIdFromState('pettyCashTransactions', rawIdStr);
      const path = `organizations/${clientId}/petty_cash/${docId}`;
      const trashPath = `organizations/${clientId}/trash/${docId}`;
      const profile = getVerifiedProfile();
      const isAdmin = isClientAdminProfile(profile);
      const nowIso = new Date().toISOString();
      const deletedBy = profile?.username || profile?.email || auth.currentUser?.email || 'authenticated_user';
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

      // 1. Immediately persist tombstone locally and clear sync signatures so 10s auto-sync
      //    and live_state snapshots can never resurrect this entry.
      addPersistentTrashIds([rawIdStr, docId], clientId);
      lastSyncedRecordSigs.delete(getRecordSigKey(clientId, 'petty_cash', rawIdStr));
      lastSyncedRecordSigs.delete(getRecordSigKey(clientId, 'petty_cash', docId));

      // 2. Persist filtered state to IndexedDB immediately and notify other tabs.
      try {
        const curState = window.__APLUS_GET_CURRENT_STATE__?.();
        if (curState) {
          const filteredPc = Array.isArray(curState.pettyCashTransactions)
            ? curState.pettyCashTransactions.filter((p: any) => {
                const pid = String(p?.id ?? '');
                return pid !== rawIdStr && pid !== docId && !activeTrashIds.has(pid);
              })
            : [];
          const nextState = { ...curState, pettyCashTransactions: filteredPc };
          void saveSnapshotToIndexedDB(nextState, false);
          broadcastLocalStateUpdate(nextState);
        }
      } catch {}

      if (!isOnline) {
        notify({
          status: 'saved_locally_pending',
          message: 'Petty cash entry deleted locally—will sync when back online',
        });
        return;
      }

      if (!auth.currentUser) {
        notify({
          status: 'saved_locally_pending',
          message: 'Petty cash entry removed locally',
        });
        return;
      }

      const isNotFoundErr = (e: any) => {
        const code = String(e?.code || '').toLowerCase();
        const msg = String(e?.message || '').toLowerCase();
        return code.includes('not-found') || msg.includes('no document to update');
      };

      let removedFromCloud = false;
      let lastErr: any = null;

      try {
        // 3. Admins archive to /trash in an isolated try/catch so trash failures never abort deletion.
        if (isAdmin) {
          try {
            await setDoc(doc(db, trashPath), {
              id: docId,
              originalId: rawIdStr,
              collection: 'petty_cash',
              clientId,
              deletedAt: nowIso,
              deletedBy,
            });
          } catch (trashErr: any) {
            console.warn('Petty cash trash record notice:', trashErr?.message);
          }

          try {
            await deleteDoc(doc(db, path));
            if (rawIdStr !== docId) {
              await deleteDoc(doc(db, `organizations/${clientId}/petty_cash/${rawIdStr}`)).catch(() => {});
            }
            await deleteDoc(doc(db, 'petty_cash', docId)).catch(() => {});
            if (rawIdStr !== docId) {
              await deleteDoc(doc(db, 'petty_cash', rawIdStr)).catch(() => {});
            }
            removedFromCloud = true;
          } catch (delErr: any) {
            lastErr = delErr;
            if (isNotFoundErr(delErr)) {
              removedFromCloud = true;
            }
          }
        }

        // 4. Non-admins (and admins if hard-delete was denied) soft-delete via updateDoc({ deletedAt }),
        //    which is permitted for writable campus members under firestore.rules.
        if (!removedFromCloud) {
          try {
            await updateDoc(doc(db, path), {
              deletedAt: nowIso,
              deletedBy,
              updatedAt: nowIso,
            });
            removedFromCloud = true;
          } catch (softErr: any) {
            lastErr = softErr;
            if (isNotFoundErr(softErr)) {
              removedFromCloud = true;
            }
          }
          if (!removedFromCloud && rawIdStr !== docId) {
            try {
              await updateDoc(doc(db, `organizations/${clientId}/petty_cash/${rawIdStr}`), {
                deletedAt: nowIso,
                deletedBy,
                updatedAt: nowIso,
              });
              removedFromCloud = true;
            } catch (softErr2: any) {
              if (isNotFoundErr(softErr2)) {
                removedFromCloud = true;
              } else if (!lastErr) {
                lastErr = softErr2;
              }
            }
          }
        }

        // 5. Remove from live_state for admins (prevents reload/cross-IP resurrection) or bump heartbeat for non-admins.
        let syncedAt = nowIso;
        if (isAdmin) {
          try {
            const liveRef = doc(db, 'organizations', clientId, 'snapshots', 'live_state');
            const liveSnap = await getDoc(liveRef);
            if (liveSnap.exists()) {
              const liveData = liveSnap.data() || {};
              const existingPc = Array.isArray(liveData.pettyCashTransactions)
                ? liveData.pettyCashTransactions
                : [];
              const prunedPc = existingPc.filter((p: any) => {
                const pid = String(p?.id ?? '');
                return pid !== rawIdStr && pid !== docId && !activeTrashIds.has(pid);
              });
              lastOwnWriteStamp = Date.now();
              await updateDoc(liveRef, {
                clientId,
                pettyCashTransactions: prunedPc,
                pettyCashCount: prunedPc.length,
                updatedAt: nowIso,
                updatedBy: deletedBy,
                lastEntityChange: `delete_petty:${docId}`,
              });
              lastAppliedCloudUpdatedAt = nowIso;
              syncedAt = nowIso;
            } else {
              syncedAt = await bumpLiveStateHeartbeat(clientId, `delete_petty:${docId}`);
            }
          } catch (liveErr: any) {
            console.warn('live_state prune notice after petty cash delete:', liveErr?.message);
            syncedAt = await bumpLiveStateHeartbeat(clientId, `delete_petty:${docId}`);
          }
        } else if (removedFromCloud) {
          syncedAt = await bumpLiveStateHeartbeat(clientId, `delete_petty:${docId}`);
        }

        if (removedFromCloud) {
          notify({
            status: 'saved_to_cloud',
            lastSyncedAt: syncedAt,
            message: isAdmin
              ? 'Petty cash entry permanently deleted from cloud'
              : 'Petty cash entry deleted and synced across devices',
          });
        } else {
          console.warn('Petty cash delete sync notice:', lastErr?.message);
          notify({
            status: 'sync_failed',
            message: `Petty cash delete failed: ${formatSyncErrorMessage(lastErr, 'Permission or network error')}`,
          });
        }
      } catch (err: any) {
        console.warn('Petty cash delete sync notice:', err?.message);
        notify({
          status: 'sync_failed',
          message: `Petty cash delete failed: ${formatSyncErrorMessage(err, 'Permission or network error')}`,
        });
      }
    },

    async reconcileBankTx(txId: string, reconciled: boolean) {
      if (!txId) return;
      const clientId = getEffectiveClientId();
      try {
        await setDoc(
          doc(db, `organizations/${clientId}/bank_reconciliations`, String(txId)),
          {
            txId,
            clientId,
            reconciled: Boolean(reconciled),
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      } catch {}
    },

    async syncActivityLog(log: any) {
      if (!log?.id) return;
      const clientId = getEffectiveClientId(log);
      try {
        await setDoc(
          doc(db, `organizations/${clientId}/audit`, String(log.id)),
          {
            ...sanitizeForFirestore(log),
            clientId,
            timestamp: new Date().toISOString(),
          },
          { merge: true }
        );
      } catch {}
    },

    async seedAll(campusesList: any[]) {
      try {
        const clientId = getEffectiveClientId();
        const batch = writeBatch(db);
        let ops = 0;
        for (const c of (campusesList || []).slice(0, 50)) {
          if (c?.id) {
            batch.set(
              doc(db, `organizations/${clientId}/campuses`, String(c.id)),
              { ...sanitizeForFirestore(c), clientId },
              { merge: true }
            );
            ops++;
          }
        }
        if (ops > 0) {
          await batch.commit();
        }
      } catch {}
    },

    // Reactive sub-second global cloud persistence via 1-second RealtimeAutoSyncScheduler
    autoSaveMasterState(state: any) {
      if (!state) return;

      // Save local cache immediately for offline resiliency
      saveSnapshotToIndexedDB(state, typeof navigator !== 'undefined' ? !navigator.onLine : false).catch(() => {});

      const scheduler = ensureAutoSyncScheduler();
      scheduler.markDirty({
        ...state,
        schoolClients: getStoredSchoolClients(),
      });
    },

    // Full multi-org & sub-campus cloud reconciliation & repair
    syncAllRemainingSubCampusData,
    triggerInstantCloudSyncAndLoad,
  };

  if (syncInitialized) return;
  syncInitialized = true;

  // Cross-tab instant synchronization channel (<50ms between browser tabs)
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      instantBroadcastChannel = new BroadcastChannel('aplus_instant_sync_v1');
      instantBroadcastChannel.onmessage = () => {
        if (auth.currentUser && navigator.onLine) {
          void ensureAutoSyncScheduler().pullNow();
        }
      };
    } catch {}
  }

  // Listen for online/offline transitions
  if (typeof window !== 'undefined') {
    window.addEventListener('offline', () => {
      notify({
        status: 'offline',
        indexedDbCached: true,
        message: 'Campus Network Disconnected — Operating on local cache',
      });
    });

    window.addEventListener('online', async () => {
      notify({
        status: 'synchronizing',
        message: 'Network Restored — Syncing queued operations to Cloud...',
      });
      try {
        const drained = await drainOfflineOutbox();
        await triggerInstantCloudSyncAndLoad();
        notify({
          status: 'saved_to_cloud',
          offlinePendingCount: 0,
          indexedDbCached: true,
          lastSyncedAt: new Date().toISOString(),
          message: `Network Restored — Synced ${drained} queued changes to Cloud`,
        });
      } catch {
        notify({ status: 'saved_to_cloud' });
      }
    });

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && auth.currentUser) {
        void ensureAutoSyncScheduler().tick();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const handleEntityChangeEvent = () => {
      if (auth.currentUser) {
        const snap = getCombinedSyncSnapshot();
        if (snap) ensureAutoSyncScheduler().markDirty(snap);
      }
    };
    window.addEventListener('aplus-clients-updated', handleEntityChangeEvent);
    window.addEventListener('aplus-global-users-updated', handleEntityChangeEvent);
    window.addEventListener('aplus-force-cloud-sync', () => {
      void triggerInstantCloudSyncAndLoad();
    });
    window.addEventListener('aplus-coa-imported', () => {
      if (auth.currentUser && isClientAdminProfile(getVerifiedProfile())) {
        void importAll157ChartOfAccountsToCloud({
          clientId: getEffectiveClientId(),
          includeAllOrganizations: false,
        }).catch(() => {});
      }
    });
  }

  window.addEventListener('aplus-logout', () => {
    syncScheduler?.stop();
    cleanupSubscriptions();
    resetSessionSyncCursors();
  });

  onAuthStateChanged(auth, (firebaseUser) => {
    if (!firebaseUser) {
      syncScheduler?.stop();
      cleanupSubscriptions();
      resetSessionSyncCursors();
    }
  });

  window.addEventListener('aplus-verified-login', () => {
    const profile = getVerifiedProfile();
    const uid = auth.currentUser?.uid || profile?.uid || '';
    const clientId = profile?.clientId || 'client-aplus';
    const userKey = `${uid}:${clientId}`;
    // Prevent duplicate back-to-back aplus-verified-login events from aborting the initial cloud load
    if (syncInFlightPromise && syncInFlightKey === userKey) {
      return;
    }
    if (cloudHydrated && activeSyncUserKey === userKey && activeUnsubscribers.length > 0) {
      ensureAutoSyncScheduler().start();
      return;
    }
    void startCrossBrowserRealtimeSync();
  });

  if (auth.currentUser && getVerifiedProfile()) {
    ensureAutoSyncScheduler().start();

    setTimeout(() => {
      startCrossBrowserRealtimeSync().catch(() => {
        window.__APLUS_MARK_CLOUD_READY__?.();
      });
    }, 100);
  } else {
    window.__APLUS_MARK_CLOUD_READY__?.();
  }
}

async function commitBatchedSetOps(ops: Array<{ ref: any; data: any }>): Promise<void> {
  if (!ops || ops.length === 0) return;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(op.ref, op.data, { merge: true });
    }
    await batch.commit();
  }
}

async function flushMasterSnapshotToCloud(state: any): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (!auth.currentUser || !cloudHydrated) return;

  await drainOfflineOutbox().catch(() => 0);

  const profile = getVerifiedProfile();
  const isAdmin = isClientAdminProfile(profile);
  const primaryClientId = getEffectiveClientId();
  const isSuperSession = Boolean(
    profile?.isSuperAdmin ||
      profile?.permissionLevel === 'level_1_platform_super_admin' ||
      !profile?.clientId
  );
  const nowIso = new Date().toISOString();
  lastOwnWriteStamp = Date.now();

  const orgSlices = buildOrgScopedStateSlices(
    state,
    primaryClientId,
    isSuperSession,
    getStoredSchoolClients() || []
  );

  let totalDenied = 0;

  for (const [orgId, orgState] of orgSlices.entries()) {
    const cleanTx = sanitizeForFirestore(orgState?.transactions || []);
    const cleanPc = sanitizeForFirestore(orgState?.pettyCashTransactions || []);
    const cleanCamp = sanitizeForFirestore(orgState?.campuses || []);
    const cleanCoa = sanitizeForFirestore(orgState?.accountHeads || []);

    // 1. ALWAYS write new/changed records to authoritative tenant subcollections FIRST
    //    so a large live_state document can NEVER block cross-device persistence.
    const writeOps: Array<{ ref: any; data: any; sigKey: string; sig: string }> = [];

    const enqueueIfChanged = (collectionName: string, items: any[]) => {
      for (const item of items) {
        if (!item?.id) continue;
        if (
          (collectionName === 'vouchers' || collectionName === 'petty_cash') &&
          !canWriteRecordForCurrentUser(item, isAdmin, profile, cleanCamp)
        ) {
          continue;
        }
        const idStr = sanitizeFirestoreDocId(item.id);
        if (!idStr) continue;
        if (isRecordTrashed(item, idStr)) continue;
        const sigKey = getRecordSigKey(orgId, collectionName, idStr);
        const candidate = { ...item, id: idStr, clientId: orgId };
        const sig = computeRecordSyncSignature(candidate);
        if (lastSyncedRecordSigs.get(sigKey) === sig) continue;
        if (
          !isAdmin &&
          collectionName === 'vouchers' &&
          !lastSyncedRecordSigs.has(sigKey) &&
          isImmutableFinalizedVoucherStatus(candidate.status)
        ) {
          continue;
        }
        const stamped = {
          ...candidate,
          ...(collectionName === 'vouchers' && auth.currentUser?.uid && !candidate.createdByUid
            ? { createdByUid: auth.currentUser.uid }
            : {}),
          updatedAt: nowIso,
        };
        writeOps.push({
          ref: doc(db, 'organizations', orgId, collectionName, idStr),
          data: stamped,
          sigKey,
          sig,
        });
      }
    };

    if (!profile?.readOnly) {
      enqueueIfChanged('vouchers', cleanTx);
      enqueueIfChanged('petty_cash', cleanPc);
      // Only org/platform admins may write campuses and chart of accounts under firestore.rules.
      if (isAdmin) {
        enqueueIfChanged('campuses', cleanCamp);
        enqueueIfChanged('account_heads', cleanCoa);
      }
    }

    if (writeOps.length > 0) {
      const result = await commitBatchedSetOpsResilient(writeOps, (op: any) => {
        if (op?.sigKey && op?.sig) {
          lastSyncedRecordSigs.set(op.sigKey, op.sig);
        }
      });
      totalDenied += result.denied;
    }

    // 2. Admins write full bounded live_state & org root heartbeat.
    //    Non-admins only bump the 4 permitted heartbeat fields so firestore.rules never blocks sync.
    if (isAdmin) {
      const liveStatePayload = buildBoundedLiveStateSnapshot({
        orgId,
        updatedAt: nowIso,
        updatedBy: profile?.username || profile?.email || 'authenticated_user',
        transactions: cleanTx,
        campuses: cleanCamp,
        pettyCashTransactions: cleanPc,
        accountHeads: cleanCoa,
        orgSettings: sanitizeForFirestore(orgState?.orgSettings || {}),
        periods: sanitizeForFirestore(orgState?.periods || []),
        reconciledBankTxIds: sanitizeForFirestore(orgState?.reconciledBankTxIds || {}),
      });

      await setDoc(
        doc(db, 'organizations', orgId, 'snapshots', 'live_state'),
        liveStatePayload,
        { merge: true }
      )
        .then(() => {
          lastAppliedCloudUpdatedAt = nowIso;
        })
        .catch((err) => {
          if (!isPermissionDeniedError(err)) throw err;
        });

      await setDoc(
        doc(db, 'organizations', orgId),
        {
          id: orgId,
          status: 'active',
          migrationStatus: 'ready',
          lastActivityAt: nowIso,
          voucherCount: cleanTx.length,
          campusCount: cleanCamp.length,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch((err) => {
        if (!isPermissionDeniedError(err)) throw err;
      });
    } else if (!profile?.readOnly && writeOps.length > 0) {
      await bumpLiveStateHeartbeat(orgId, `auto_sync:${writeOps.length}`);
    }
  }

  lastOwnWriteStamp = Date.now();
  await saveSnapshotToIndexedDB(state, false);
  broadcastLocalStateUpdate(state);

  if (totalDenied > 0) {
    notify({
      status: 'sync_failed',
      offlinePendingCount: 0,
      indexedDbCached: true,
      lastSyncedAt: nowIso,
      message: `${totalDenied} record(s) denied by Firestore security rules — check console for details`,
    });
    return;
  }

  const flushedScopeSet = getAllowedCampusIdsForCurrentUser(
    state?.campuses || [],
    lastServerMembershipCampusId
  );
  const flushedScopeLabel = formatCampusSyncScopeLabel(
    (state?.campuses || []).filter((c: any) => isCampusInAllowedSet(c, flushedScopeSet)),
    Boolean(flushedScopeSet)
  );
  const flushedVoucherCount = flushedScopeSet
    ? (state?.transactions || []).filter((t: any) =>
        isRecordInAllowedCampuses(t, flushedScopeSet, state?.campuses || [])
      ).length
    : state?.transactions?.length || 0;

  notify({
    status: 'saved_to_cloud',
    offlinePendingCount: 0,
    indexedDbCached: true,
    lastSyncedAt: nowIso,
    message: `Auto-synced to cloud (${flushedVoucherCount} vouchers · ${flushedScopeLabel})`,
  });
}

async function pullDeltaCloudUpdate(options?: { forceSubPull?: boolean }): Promise<void> {
  if (!auth.currentUser || !cloudHydrated) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const clientId = lastServerMembershipClientId || getEffectiveClientId();
  const forceSubPull = Boolean(options?.forceSubPull) || Date.now() - lastSubcollectionPullAt >= 10000;
  try {
    const snap = await getDoc(doc(db, 'organizations', clientId, 'snapshots', 'live_state'));
    const nowIso = new Date().toISOString();
    const data = snap.exists() ? snap.data() || {} : {};
    const remoteUpdatedAt = String(data?.updatedAt || '');
    const remoteResetEpoch = Number(data?.dataResetEpoch || 0);
    const hasNewResetEpoch = remoteResetEpoch > lastSeenDataResetEpoch;
    const withinOwnEchoWindow =
      Date.now() - lastOwnWriteStamp < 1200 && remoteUpdatedAt === lastAppliedCloudUpdatedAt;

    if (
      hasNewResetEpoch ||
      forceSubPull ||
      ((remoteUpdatedAt && remoteUpdatedAt !== lastAppliedCloudUpdatedAt) && !withinOwnEchoWindow)
    ) {
      const cur = window.__APLUS_GET_CURRENT_STATE__?.();
      if (cur) {
        if (remoteUpdatedAt) {
          lastAppliedCloudUpdatedAt = remoteUpdatedAt;
        }
        if (hasNewResetEpoch) {
          lastSeenDataResetEpoch = remoteResetEpoch;
          lastSyncedRecordSigs.clear();
          clearOperationalLocalStorage();
          void clearAllRecentVoucherSearches();
        }

        const remoteNeedsSubcollectionPull =
          !hasNewResetEpoch &&
          (forceSubPull ||
            !snap.exists() ||
            Boolean(data.snapshotOverflow) ||
            Boolean(data.lastEntityChange) ||
            (Number(data.voucherCount) || 0) > (Array.isArray(data.transactions) ? data.transactions.length : 0) ||
            (Number(data.pettyCashCount) || 0) > (Array.isArray(data.pettyCashTransactions) ? data.pettyCashTransactions.length : 0));

        let subData: Awaited<ReturnType<typeof fetchOrgCollectionsFromFirestore>> | null = null;
        let extraDeltaDatasets: Array<Awaited<ReturnType<typeof fetchOrgCollectionsFromFirestore>>> = [];
        if (remoteNeedsSubcollectionPull) {
          lastSubcollectionPullAt = Date.now();
          subData = await fetchOrgCollectionsFromFirestore(clientId, lastServerMembershipCampusId).catch(() => null);
          const profileForDelta = getVerifiedProfile();
          const isSuperDelta = Boolean(
            profileForDelta?.isSuperAdmin ||
              profileForDelta?.permissionLevel === 'level_1_platform_super_admin' ||
              !profileForDelta?.clientId
          );
          if (isSuperDelta && forceSubPull) {
            const extraIds = collectAuthorizedOrgIds(
              profileForDelta,
              clientId,
              true,
              getStoredSchoolClients() || [],
              cur
            ).filter((id) => id && id !== clientId);
            if (extraIds.length > 0) {
              const settledExtra = await Promise.allSettled(
                extraIds.map((oid) => fetchOrgCollectionsFromFirestore(oid))
              );
              extraDeltaDatasets = settledExtra
                .filter(
                  (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof fetchOrgCollectionsFromFirestore>>> =>
                    r.status === 'fulfilled'
                )
                .map((r) => r.value);
            }
          }
        }

        const mergedExtraTrash = new Set<string>();
        if (subData) {
          for (const id of subData.trashIds) mergedExtraTrash.add(id);
        }
        for (const extra of extraDeltaDatasets) {
          for (const id of extra.trashIds) mergedExtraTrash.add(id);
        }

        const combinedSubCampuses = subData
          ? extraDeltaDatasets.reduce(
              (acc, extra) => mergeCloudCollections(acc, extra.campuses, extra.trashIds),
              subData.campuses
            )
          : [];
        const combinedSubVouchers = subData
          ? extraDeltaDatasets.reduce(
              (acc, extra) => mergeCloudCollections(acc, extra.vouchers, extra.trashIds),
              subData.vouchers
            )
          : [];
        const combinedSubPetty = subData
          ? extraDeltaDatasets.reduce(
              (acc, extra) => mergeCloudCollections(acc, extra.pettyCash, extra.trashIds),
              subData.pettyCash
            )
          : [];
        const combinedSubHeads =
          subData && subData.accountHeads.length > 0
            ? subData.accountHeads
            : extraDeltaDatasets.find((e) => e.accountHeads.length > 0)?.accountHeads || [];

        const refCampuses = mergeCloudCollections(
          cur.campuses || [],
          subData && combinedSubCampuses.length > 0
            ? combinedSubCampuses
            : Array.isArray(data.campuses)
            ? data.campuses
            : [],
          subData ? mergedExtraTrash : activeTrashIds
        );
        const allowedDeltaSet = getAllowedCampusIdsForCurrentUser(
          refCampuses,
          lastServerMembershipCampusId
        );

        const rawIncomingCampuses = subData && combinedSubCampuses.length > 0
          ? mergeCloudCollections(cur.campuses || [], combinedSubCampuses, mergedExtraTrash)
          : Array.isArray(data.campuses) && data.campuses.length > 0
          ? mergeCloudCollections(cur.campuses || [], data.campuses, activeTrashIds)
          : cur.campuses || [];
        const incomingCampuses = allowedDeltaSet
          ? rawIncomingCampuses.filter((c: any) => isCampusInAllowedSet(c, allowedDeltaSet))
          : rawIncomingCampuses;

        const rawIncomingHeads = combinedSubHeads.length > 0
          ? combinedSubHeads
          : Array.isArray(data.accountHeads) && data.accountHeads.length > 0
          ? data.accountHeads
          : cur.accountHeads;

        const normCampusRef = <T extends Record<string, any>>(item: T): T => {
          if (!item || !item.campusId || refCampuses.length === 0) return item;
          const canon = resolveCanonicalCampusId(String(item.campusId), refCampuses);
          return canon && canon !== item.campusId ? { ...item, campusId: canon } : item;
        };

        const activeTrash = subData ? mergeTrashSets(clientId, mergedExtraTrash) : mergeTrashSets(clientId);
        activeTrashIds = activeTrash;

        // Prune records missing from an authoritative, error-free subcollection fetch
        // (deleted on another IP/device), while preserving genuine pending outbox or brand-new local entries.
        const remoteRemovedVIds = new Set<string>();
        const remoteRemovedPIds = new Set<string>();
        const canPruneMissingFromCloud = Boolean(
          subData && !subData.hadPermissionError && Date.now() - lastOwnWriteStamp > 10000
        );
        if (canPruneMissingFromCloud && subData) {
          const pendingOutboxIds = await getPendingOutboxTargetIds();
          const nowMs = Date.now();
          const allCloudVIds = new Set<string>();
          for (const v of combinedSubVouchers) {
            const vid = String(v?.id || '');
            if (vid) {
              allCloudVIds.add(vid);
              const safe = sanitizeFirestoreDocId(vid);
              if (safe) allCloudVIds.add(safe);
            }
          }
          const allCloudPIds = new Set<string>();
          for (const p of combinedSubPetty) {
            const pid = String(p?.id || '');
            if (pid) {
              allCloudPIds.add(pid);
              const safe = sanitizeFirestoreDocId(pid);
              if (safe) allCloudPIds.add(safe);
            }
          }
          const cleanOrgIds = new Set<string>([clientId]);
          for (const extra of extraDeltaDatasets) {
            if (!extra.hadPermissionError) cleanOrgIds.add(extra.orgId);
          }
          for (const t of cur.transactions || []) {
            const tid = String(t?.id || '');
            const tDocId = sanitizeFirestoreDocId(tid) || tid;
            const tOrg = String(t?.clientId || clientId);
            if (!tid || !cleanOrgIds.has(tOrg)) continue;
            if (
              !allCloudVIds.has(tid) &&
              !allCloudVIds.has(tDocId) &&
              !pendingOutboxIds.has(tid) &&
              !pendingOutboxIds.has(tDocId) &&
              !isRecentlyModifiedLocalRecord(t, nowMs) &&
              (forceSubPull || lastSyncedRecordSigs.has(getRecordSigKey(tOrg, 'vouchers', tDocId)))
            ) {
              remoteRemovedVIds.add(tid);
              lastSyncedRecordSigs.delete(getRecordSigKey(tOrg, 'vouchers', tDocId));
            }
          }
          for (const p of cur.pettyCashTransactions || []) {
            const pid = String(p?.id || '');
            const pDocId = sanitizeFirestoreDocId(pid) || pid;
            const pOrg = String(p?.clientId || clientId);
            if (!pid || !cleanOrgIds.has(pOrg)) continue;
            if (
              !allCloudPIds.has(pid) &&
              !allCloudPIds.has(pDocId) &&
              !pendingOutboxIds.has(pid) &&
              !pendingOutboxIds.has(pDocId) &&
              !isRecentlyModifiedLocalRecord(p, nowMs) &&
              (forceSubPull || lastSyncedRecordSigs.has(getRecordSigKey(pOrg, 'petty_cash', pDocId)))
            ) {
              remoteRemovedPIds.add(pid);
              lastSyncedRecordSigs.delete(getRecordSigKey(pOrg, 'petty_cash', pDocId));
            }
          }
        }

        const scopeDeltaCurTx = allowedDeltaSet
          ? (cur.transactions || []).filter((t: any) => isRecordInAllowedCampuses(t, allowedDeltaSet, refCampuses))
          : cur.transactions || [];
        const scopeDeltaMasterTx = Array.isArray(data.transactions)
          ? allowedDeltaSet
            ? data.transactions.filter((t: any) => isRecordInAllowedCampuses(t, allowedDeltaSet, refCampuses))
            : data.transactions
          : [];
        const scopeDeltaSubTx = subData
          ? allowedDeltaSet
            ? combinedSubVouchers.filter((t: any) => isRecordInAllowedCampuses(t, allowedDeltaSet, refCampuses))
            : combinedSubVouchers
          : [];

        const nextTransactions = hasNewResetEpoch
          ? []
          : subData
          ? sortRecordsByDateDesc(
              mergeCloudCollections(scopeDeltaCurTx, scopeDeltaSubTx, activeTrash, remoteRemovedVIds)
            ).map(normCampusRef)
          : scopeDeltaMasterTx.length > 0
          ? sortRecordsByDateDesc(
              mergeCloudCollections(scopeDeltaCurTx, scopeDeltaMasterTx, activeTrash)
            ).map(normCampusRef)
          : scopeDeltaCurTx.map(normCampusRef);

        const scopeDeltaCurPc = allowedDeltaSet
          ? (cur.pettyCashTransactions || []).filter((p: any) =>
              isRecordInAllowedCampuses(p, allowedDeltaSet, refCampuses)
            )
          : cur.pettyCashTransactions || [];
        const scopeDeltaMasterPc = Array.isArray(data.pettyCashTransactions)
          ? allowedDeltaSet
            ? data.pettyCashTransactions.filter((p: any) =>
                isRecordInAllowedCampuses(p, allowedDeltaSet, refCampuses)
              )
            : data.pettyCashTransactions
          : [];
        const scopeDeltaSubPc = subData
          ? allowedDeltaSet
            ? combinedSubPetty.filter((p: any) => isRecordInAllowedCampuses(p, allowedDeltaSet, refCampuses))
            : combinedSubPetty
          : [];

        const nextPettyCash = hasNewResetEpoch
          ? []
          : subData
          ? sortRecordsByDateDesc(
              mergeCloudCollections(scopeDeltaCurPc, scopeDeltaSubPc, activeTrash, remoteRemovedPIds)
            ).map(normCampusRef)
          : scopeDeltaMasterPc.length > 0
          ? sortRecordsByDateDesc(
              mergeCloudCollections(scopeDeltaCurPc, scopeDeltaMasterPc, activeTrash)
            ).map(normCampusRef)
          : scopeDeltaCurPc.map(normCampusRef);

        const syncedCampuses = recomputeCampusPettyBalances(
          incomingCampuses,
          nextPettyCash,
          clientId,
          Boolean(subData && !subData.hadPermissionError)
        );

        const hydrated = {
          ...cur,
          transactions: nextTransactions,
          campuses: syncedCampuses,
          pettyCashTransactions: nextPettyCash,
          accountHeads: mergeOfficial157ChartOfAccounts(rawIncomingHeads).merged,
          activityLogs: Array.isArray(data.activityLogs) ? data.activityLogs : cur.activityLogs,
          reconciledBankTxIds:
            data.reconciledBankTxIds && typeof data.reconciledBankTxIds === 'object'
              ? data.reconciledBankTxIds
              : cur.reconciledBankTxIds,
          backupSnapshots: Array.isArray(data.backupSnapshots)
            ? data.backupSnapshots
            : cur.backupSnapshots,
          orgSettings: data.orgSettings || cur.orgSettings,
          periods: Array.isArray(data.periods) && data.periods.length > 0 ? data.periods : cur.periods,
        };
        if (subData) {
          seedRecordSyncSigs(clientId, 'vouchers', subData.vouchers);
          seedRecordSyncSigs(clientId, 'petty_cash', subData.pettyCash);
          seedRecordSyncSigs(clientId, 'campuses', subData.campuses);
          for (const extra of extraDeltaDatasets) {
            seedRecordSyncSigs(extra.orgId, 'vouchers', extra.vouchers);
            seedRecordSyncSigs(extra.orgId, 'petty_cash', extra.pettyCash);
            seedRecordSyncSigs(extra.orgId, 'campuses', extra.campuses);
          }
        }
        window.__APLUS_HYDRATE_FROM_CLOUD__?.(hydrated);
        syncScheduler?.markAppliedFromCloud({
          ...hydrated,
          schoolClients: getStoredSchoolClients(),
        });
        await saveSnapshotToIndexedDB(hydrated, false);
        notify({
          status: 'saved_to_cloud',
          lastSyncedAt: nowIso,
          lastCloudLoadAt: nowIso,
          message: hasNewResetEpoch
            ? 'Production zero-data reset synced from cloud (Organizations, Main Campuses & Global Users preserved)'
            : `Auto-loaded latest cloud update (${hydrated.transactions?.length || 0} vouchers)`,
        });
        return;
      }
    }

    notify({ lastCloudLoadAt: nowIso });
  } catch (err: any) {
    console.warn('[AutoSync] Delta load check notice:', err?.message);
  }
}

function ensureAutoSyncScheduler(): RealtimeAutoSyncScheduler {
  if (!syncScheduler) {
    syncScheduler = new RealtimeAutoSyncScheduler({
      tickIntervalMs: 1000,
      debounceMs: 250,
      maxWaitMs: 1000,
      cloudLoadIntervalMs: 2000,
      getSnapshot: () => getCombinedSyncSnapshot(),
      canSyncNetwork: () => {
        if (!autoSyncEnabled || !cloudHydrated) return false;
        if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return false;
        return Boolean(auth.currentUser);
      },
      hasPendingOutbox: hasPendingOutboxOps,
      onFlushChanges: async (snapshot) => {
        await flushMasterSnapshotToCloud(snapshot);
      },
      onPullLatest: async () => {
        await pullDeltaCloudUpdate();
      },
    });
  }
  return syncScheduler;
}

function dispatchGlobalUsersSyncedEvent(usersList: GlobalUserRecord[]) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('aplus-global-users-synced', { detail: usersList }));
  } catch {}
}

export interface SyncRefreshOptions {
  forceRefresh?: boolean;
  deltaOnly?: boolean;
}

export interface SubCampusSyncSummary {
  orgsSynced: number;
  campusesSynced: number;
  vouchersSynced: number;
  pettyCashSynced: number;
  repairedCampusLinks: number;
  pushedBackToCloud: number;
  unassignedVouchers: number;
  unassignedPettyCash: number;
  hadPermissionError?: boolean;
  errorMessage?: string;
  campusScopeLabel?: string;
  isBranchLocked?: boolean;
  completedAt: string;
}

function isLevel2OwnerProfile(profile: any): boolean {
  if (!profile) return false;
  const role = String(profile.role || '').toLowerCase();
  const perm = String(profile.permissionLevel || '').toLowerCase();
  return (
    role === 'level_2_client_super_admin' ||
    role === 'level_2_client_admin' ||
    perm === 'level_2_client_super_admin' ||
    perm === 'level_2_client_admin' ||
    role.includes('client_super_admin') ||
    Boolean(profile.clientId && role.includes('client_admin'))
  );
}

async function resolveCampusMetadataFromCredentials(
  targetOrgId: string,
  baseCampuses: any[],
  isLevel2Owner: boolean,
  isSuperSession: boolean,
  fallbackCampusId?: string,
  registeredClients?: any[],
  fallbackCampusName?: string
): Promise<any[]> {
  if (!auth.currentUser) return baseCampuses;
  const next = Array.isArray(baseCampuses) ? [...baseCampuses] : [];
  const hasCampusMatch = (cid: string, code?: string) => {
    const cidLow = String(cid || '').trim().toLowerCase();
    const codeLow = String(code || '').trim().toLowerCase();
    return next.some((c: any) => {
      if (!c) return false;
      const existingId = String(c.id || '').trim().toLowerCase();
      const existingCode = String(c.code || '').trim().toLowerCase();
      return (cidLow && existingId === cidLow) || (codeLow && existingCode === codeLow);
    });
  };

  if (isLevel2Owner || isSuperSession) {
    try {
      const orgClient = (registeredClients || []).find((cl: any) => cl?.id === targetOrgId);
      const orgMainCampusId = String(orgClient?.mainCampusId || '').trim();
      const credQuery = isSuperSession
        ? collection(db, 'campus_credentials')
        : query(collection(db, 'campus_credentials'), where('clientId', '==', targetOrgId));
      const snap = await getDocs(credQuery);
      for (const docSnap of snap.docs) {
        const cd = docSnap.data() as any;
        const docClientId = String(cd?.clientId || '').trim();
        const belongsToOrg = isSuperSession
          ? Boolean(docClientId || docSnap.id)
          : docClientId === targetOrgId ||
            (!docClientId && orgMainCampusId && (docSnap.id === orgMainCampusId || cd?.parentCampusId === orgMainCampusId));
        if (!belongsToOrg) continue;
        const cid = String(cd?.id || docSnap.id).trim();
        const code = String(cd?.campusCode || cid).trim();
        if (!cid || hasCampusMatch(cid, code)) continue;
        next.push({
          id: cid,
          code,
          name: String(cd?.campusName || code || cid),
          clientId: docClientId || targetOrgId,
          parentCampusId: cd?.parentCampusId || (!cd?.isMainCampus && orgMainCampusId ? orgMainCampusId : undefined),
          isMainCampus: Boolean(cd?.isMainCampus || (orgMainCampusId && cid === orgMainCampusId)),
          status: 'active',
          _isCredentialFallback: true,
        });
      }
    } catch {}
    return next;
  }

  const targetCid = String(fallbackCampusId || '').trim();
  if (!targetCid || targetCid === 'all') return next;
  const canonTarget = next.length > 0 ? resolveCanonicalCampusId(targetCid, next) : targetCid;
  if (hasCampusMatch(targetCid) || hasCampusMatch(String(canonTarget))) return next;
  try {
    const credSnap = await getDoc(doc(db, 'campus_credentials', targetCid));
    if (credSnap.exists()) {
      const cd = credSnap.data() as any;
      next.push({
        id: targetCid,
        code: String(cd?.campusCode || targetCid),
        name: String(cd?.campusName || fallbackCampusName || targetCid),
        clientId: String(cd?.clientId || targetOrgId),
        isMainCampus: Boolean(cd?.isMainCampus),
        status: 'active',
        _isCredentialFallback: true,
      });
    }
  } catch {}
  return next;
}

function collectAuthorizedOrgIds(
  profile: any,
  primaryClientId: string,
  isSuperSession: boolean,
  registeredClients: any[],
  localState?: any
): string[] {
  if (!isSuperSession) return [primaryClientId];
  const ids = new Set<string>([primaryClientId]);
  for (const cl of registeredClients || []) {
    const cid = String(cl?.id || '').trim();
    if (cid) ids.add(cid);
  }
  for (const arr of [
    localState?.campuses,
    localState?.transactions,
    localState?.pettyCashTransactions,
  ]) {
    if (Array.isArray(arr)) {
      for (const item of arr) {
        const cid = String(item?.clientId || '').trim();
        if (cid) ids.add(cid);
      }
    }
  }
  return Array.from(ids);
}

/**
 * Fetches ALL subcollections across every authorized organization & sub-campus,
 * canonicalizes campusId aliases, recalculates sub-campus petty cash balances,
 * and pushes any missing or repaired records back to Firestore.
 */
export async function syncAllRemainingSubCampusData(
  options?: SyncRefreshOptions
): Promise<SubCampusSyncSummary> {
  const completedAt = new Date().toISOString();
  const forceRefresh = Boolean(options?.forceRefresh);
  const emptySummary: SubCampusSyncSummary = {
    orgsSynced: 0,
    campusesSynced: 0,
    vouchersSynced: 0,
    pettyCashSynced: 0,
    repairedCampusLinks: 0,
    pushedBackToCloud: 0,
    unassignedVouchers: 0,
    unassignedPettyCash: 0,
    completedAt,
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const msg = 'Cannot sync sub-campuses while offline.';
    notify({ status: 'offline', message: msg });
    return { ...emptySummary, errorMessage: msg };
  }
  if (!auth.currentUser) {
    const msg = 'Sign in first to sync remaining sub-campus data.';
    notify({ status: 'idle', message: msg });
    return { ...emptySummary, errorMessage: msg };
  }

  const profile = getVerifiedProfile();
  let primaryClientId = profile?.clientId || 'client-aplus';
  const isSuperSession = Boolean(
    profile?.isSuperAdmin ||
      profile?.permissionLevel === 'level_1_platform_super_admin' ||
      !profile?.clientId
  );
  const isLevel2Session = !isSuperSession && isLevel2OwnerProfile(profile);
  const isBranchLockedSync = !isSuperSession && !isLevel2Session && !isClientAdminProfile(profile);

  notify({
    status: 'synchronizing',
    message: forceRefresh
      ? isBranchLockedSync
        ? 'Force-refreshing your campus vouchers and petty cash from cloud...'
        : 'Force-refreshing campuses, vouchers, and petty cash from cloud...'
      : isBranchLockedSync
      ? 'Scanning & syncing your campus entries...'
      : 'Scanning & syncing all sub-campuses and remaining entries...',
  });

  if (forceRefresh) {
    lastPermRetryAt = 0;
    await auth.currentUser.getIdToken(true).catch(() => {});
  }

  // Refresh clients registry for Level 1 Super Admin & Level 2 Org Owners
  let registeredClients: any[] = getStoredSchoolClients() || [];
  try {
    const clientsSnap = await getDoc(doc(db, 'system_state', 'school_clients_registry'));
    if (clientsSnap.exists() && Array.isArray(clientsSnap.data()?.clients)) {
      registeredClients = clientsSnap.data().clients;
      saveStoredSchoolClients(registeredClients);
    }
  } catch {}

  const localState = window.__APLUS_GET_CURRENT_STATE__?.() || {};
  let orgIds = collectAuthorizedOrgIds(
    profile,
    primaryClientId,
    isSuperSession,
    registeredClients,
    localState
  );

  // Proactively resolve authoritative server membership campus scope for non-admins so first read matches Firestore rules
  if (!isSuperSession && !isLevel2Session && !lastServerMembershipCampusId && auth.currentUser) {
    const srv = await fetchAndCacheServerMembershipScope();
    if (srv.clientId && srv.clientId !== primaryClientId) {
      primaryClientId = srv.clientId;
      orgIds = collectAuthorizedOrgIds(
        profile,
        primaryClientId,
        isSuperSession,
        registeredClients,
        localState
      );
    }
  }

  let settled = await Promise.allSettled(
    orgIds.map((oid) => fetchOrgCollectionsFromFirestore(oid, lastServerMembershipCampusId))
  );
  let datasets = settled
    .filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof fetchOrgCollectionsFromFirestore>>> =>
        r.status === 'fulfilled'
    )
    .map((r) => r.value);

  // Reconcile server membership clientId/campusId/delegatedCampusIds if any org read hit permission-denied
  let serverMembershipCampusId: string | undefined = lastServerMembershipCampusId;
  const initialPermErr = datasets.some((d) => d.hadPermissionError);
  if (initialPermErr && auth.currentUser) {
    await auth.currentUser.getIdToken(true).catch(() => {});
    const srv = await fetchAndCacheServerMembershipScope();
    serverMembershipCampusId = srv.campusId || lastServerMembershipCampusId;
    if (srv.clientId && srv.clientId !== primaryClientId) {
      primaryClientId = srv.clientId;
      orgIds = collectAuthorizedOrgIds(
        profile,
        primaryClientId,
        isSuperSession,
        registeredClients,
        localState
      );
    }
    settled = await Promise.allSettled(
      orgIds.map((oid) => fetchOrgCollectionsFromFirestore(oid, serverMembershipCampusId))
    );
    datasets = settled
      .filter(
        (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof fetchOrgCollectionsFromFirestore>>> =>
          r.status === 'fulfilled'
      )
      .map((r) => r.value);
  }

  const hasFatalPermError =
    datasets.length === 0 ||
    (datasets.every((d) => d.hadPermissionError) &&
      datasets.every(
        (d) => d.campuses.length === 0 && d.vouchers.length === 0 && d.pettyCash.length === 0
      ));

  if (hasFatalPermError) {
    const fallbackCampuses = await resolveCampusMetadataFromCredentials(
      primaryClientId,
      Array.isArray(localState.campuses) ? localState.campuses : [],
      isLevel2Session,
      isSuperSession,
      serverMembershipCampusId || profile?.campusId,
      registeredClients,
      profile?.campusName
    );
    if (fallbackCampuses.length > (Array.isArray(localState.campuses) ? localState.campuses.length : 0)) {
      window.__APLUS_HYDRATE_FROM_CLOUD__?.({ ...localState, campuses: fallbackCampuses });
    }
    const errMsg = `Access denied while syncing cloud records for ${primaryClientId}. Confirm your user membership and retry.`;
    notify({ status: 'sync_failed', message: errMsg });
    return {
      ...emptySummary,
      campusesSynced: fallbackCampuses.length,
      hadPermissionError: true,
      errorMessage: errMsg,
    };
  }

  // Drain queued offline writes first so pendingOutboxIds only holds entries not yet confirmed in cloud
  await drainOfflineOutbox().catch(() => 0);
  const pendingOutboxIds = await getPendingOutboxTargetIds();
  const syncNowMs = Date.now();

  const allTrashIds = new Set<string>();
  const cleanCloudOrgIds = new Set<string>();
  const cloudVoucherIdsByOrg = new Map<string, Set<string>>();
  const cloudPettyIdsByOrg = new Map<string, Set<string>>();
  const subVoucherMap = new Map<string, Set<string>>();
  const subPettyMap = new Map<string, Set<string>>();
  const subCampusMap = new Map<string, Set<string>>();
  const subCoaMap = new Map<string, Set<string>>();

  for (const ds of datasets) {
    for (const id of ds.trashIds) allTrashIds.add(id);
    subVoucherMap.set(ds.orgId, new Set(ds.subVouchers.map((v: any) => String(v.id))));
    subPettyMap.set(ds.orgId, new Set(ds.subPettyCash.map((p: any) => String(p.id))));
    subCampusMap.set(ds.orgId, new Set(ds.subCampuses.map((c: any) => String(c.id))));
    subCoaMap.set(ds.orgId, new Set(ds.accountHeads.map((a: any) => String(a.id))));
    if (!ds.hadPermissionError) {
      cleanCloudOrgIds.add(ds.orgId);
      const vIds = new Set<string>();
      for (const v of ds.vouchers) {
        const id = String(v?.id || '');
        if (id) {
          vIds.add(id);
          const safe = sanitizeFirestoreDocId(id);
          if (safe) vIds.add(safe);
        }
      }
      cloudVoucherIdsByOrg.set(ds.orgId, vIds);
      const pIds = new Set<string>();
      for (const p of ds.pettyCash) {
        const id = String(p?.id || '');
        if (id) {
          pIds.add(id);
          const safe = sanitizeFirestoreDocId(id);
          if (safe) pIds.add(safe);
        }
      }
      cloudPettyIdsByOrg.set(ds.orgId, pIds);
    }
  }

  // Keep local records missing from an authoritative cloud fetch ONLY if they are genuinely
  // queued in the offline outbox or created/updated locally within the last 15 seconds.
  // This prevents stale browser caches from resurrecting deleted records for non-admins.
  const keepLocalIfAuthoritative = (
    rec: any,
    collectionName: 'vouchers' | 'petty_cash',
    cloudIdsByOrg: Map<string, Set<string>>
  ): boolean => {
    const rawId = String(rec?.id || '');
    if (!rawId) return false;
    const safeId = sanitizeFirestoreDocId(rawId) || rawId;
    const recOrg = String(rec?.clientId || primaryClientId);
    if (!cleanCloudOrgIds.has(recOrg)) return true;
    const orgCloudIds = cloudIdsByOrg.get(recOrg);
    if (orgCloudIds?.has(rawId) || orgCloudIds?.has(safeId)) return true;
    if (pendingOutboxIds.has(rawId) || pendingOutboxIds.has(safeId)) return true;
    if (isRecentlyModifiedLocalRecord(rec, syncNowMs)) return true;
    if (!forceRefresh && Date.now() - lastOwnWriteStamp < 10000) return true;
    lastSyncedRecordSigs.delete(getRecordSigKey(recOrg, collectionName, safeId));
    return false;
  };

  let mergedCampuses: any[] = Array.isArray(localState.campuses) ? [...localState.campuses] : [];
  let mergedVouchers: any[] = (Array.isArray(localState.transactions) ? localState.transactions : []).filter(
    (v: any) => keepLocalIfAuthoritative(v, 'vouchers', cloudVoucherIdsByOrg)
  );
  let mergedPetty: any[] = (
    Array.isArray(localState.pettyCashTransactions) ? localState.pettyCashTransactions : []
  ).filter((p: any) => keepLocalIfAuthoritative(p, 'petty_cash', cloudPettyIdsByOrg));
  let mergedCOA: any[] = Array.isArray(localState.accountHeads) ? [...localState.accountHeads] : [];

  for (const ds of datasets) {
    mergedCampuses = mergeCloudCollections(mergedCampuses, ds.campuses, ds.trashIds);
    mergedVouchers = mergeCloudCollections(mergedVouchers, ds.vouchers, ds.trashIds);
    mergedPetty = mergeCloudCollections(mergedPetty, ds.pettyCash, ds.trashIds);
    if (ds.accountHeads.length > 0) {
      mergedCOA = mergeCloudCollections(mergedCOA, ds.accountHeads, ds.trashIds);
    }
  }

  activeTrashIds = mergeTrashSets(primaryClientId, allTrashIds);

  // Backfill any missing campus metadata from campus_credentials (especially for Level 2 org owners & branch logins)
  mergedCampuses = await resolveCampusMetadataFromCredentials(
    primaryClientId,
    mergedCampuses.filter((c: any) => !c?._isCredentialFallback),
    isLevel2Session,
    isSuperSession,
    serverMembershipCampusId || profile?.campusId,
    registeredClients,
    profile?.campusName
  );

  // Canonicalize campusId & clientId across every voucher and petty cash slip
  const allowedSyncCampusSet = getAllowedCampusIdsForCurrentUser(
    mergedCampuses,
    serverMembershipCampusId || lastServerMembershipCampusId
  );
  const campusById = new Map<string, any>();
  for (const c of mergedCampuses) {
    if (c?.id) campusById.set(String(c.id), c);
  }

  let repairedCampusLinks = 0;
  let unassignedVouchers = 0;
  let unassignedPettyCash = 0;

  const normalizeRecord = (rec: any, kind: 'voucher' | 'petty') => {
    const rawCid = String(rec?.campusId || '').trim();
    const canonCid =
      rawCid && rawCid.toLowerCase() !== 'all' && mergedCampuses.length > 0
        ? resolveCanonicalCampusId(rawCid, mergedCampuses)
        : rawCid;
    const matchedCampus = canonCid ? campusById.get(String(canonCid)) : null;
    if (!matchedCampus) {
      if (kind === 'voucher') unassignedVouchers += 1;
      else unassignedPettyCash += 1;
    }
    const targetClientId = matchedCampus?.clientId || rec?.clientId || primaryClientId;
    const changed =
      (Boolean(canonCid) && canonCid !== rec?.campusId) || targetClientId !== rec?.clientId;
    if (changed) repairedCampusLinks += 1;
    return {
      changed,
      record: {
        ...rec,
        ...(canonCid ? { campusId: canonCid } : {}),
        clientId: targetClientId,
      },
    };
  };

  const finalVouchers: any[] = [];
  const changedVouchers: any[] = [];
  for (const v of sortRecordsByDateDesc(mergedVouchers)) {
    if (allowedSyncCampusSet && !isRecordInAllowedCampuses(v, allowedSyncCampusSet, mergedCampuses)) {
      continue;
    }
    const res = normalizeRecord(v, 'voucher');
    finalVouchers.push(res.record);
    if (res.changed) changedVouchers.push(res.record);
  }

  const finalPettyCash: any[] = [];
  const changedPetty: any[] = [];
  for (const p of sortRecordsByDateDesc(mergedPetty)) {
    if (allowedSyncCampusSet && !isRecordInAllowedCampuses(p, allowedSyncCampusSet, mergedCampuses)) {
      continue;
    }
    const res = normalizeRecord(p, 'petty');
    finalPettyCash.push(res.record);
    if (res.changed) changedPetty.push(res.record);
  }

  // Recalculate each authorized campus's currentPettyCash from canonical petty cash slips
  const scopedMergedCampuses = allowedSyncCampusSet
    ? mergedCampuses.filter((c: any) => isCampusInAllowedSet(c, allowedSyncCampusSet))
    : mergedCampuses;
  const finalCampuses = recomputeCampusPettyBalances(
    scopedMergedCampuses,
    finalPettyCash,
    primaryClientId,
    cleanCloudOrgIds.size > 0 && !datasets.some((d) => d.hadPermissionError)
  );

  const finalCOA = mergeOfficial157ChartOfAccounts(mergedCOA).merged;

  // Build org-scoped slices & push missing or repaired records back into Firestore subcollections
  const writeOps: Array<{ ref: any; data: any }> = [];
  const changedVIds = new Set(changedVouchers.map((v) => String(v.id)));
  const changedPIds = new Set(changedPetty.map((p) => String(p.id)));
  const orgSlices = buildOrgScopedStateSlices(
    {
      ...localState,
      campuses: finalCampuses,
      transactions: finalVouchers,
      pettyCashTransactions: finalPettyCash,
      accountHeads: finalCOA,
    },
    primaryClientId,
    isSuperSession,
    registeredClients
  );

  const isAdminSession = isClientAdminProfile(profile);

  for (const [orgId, slice] of orgSlices.entries()) {
    const subV = subVoucherMap.get(orgId) || new Set<string>();
    const subP = subPettyMap.get(orgId) || new Set<string>();
    const subC = subCampusMap.get(orgId) || new Set<string>();
    const subA = subCoaMap.get(orgId) || new Set<string>();

    if (isAdminSession) {
      for (const c of slice.campuses || []) {
        if (c?.id && !subC.has(String(c.id))) {
          writeOps.push({
            ref: doc(db, 'organizations', orgId, 'campuses', String(c.id)),
            data: { ...sanitizeForFirestore(c), clientId: orgId, updatedAt: completedAt },
          });
        }
      }
    }
    let skippedFinalizedCount = 0;
    for (const v of slice.transactions || []) {
      if (!canWriteRecordForCurrentUser(v, isAdminSession, profile, mergedCampuses)) continue;
      const docId = sanitizeFirestoreDocId(v?.id);
      if (isRecordTrashed(v, docId)) continue;
      if (docId && (!subV.has(docId) || changedVIds.has(String(v.id)))) {
        if (!subV.has(docId) && isImmutableFinalizedVoucherStatus(v.status)) {
          skippedFinalizedCount += 1;
          continue;
        }
        writeOps.push({
          ref: doc(db, 'organizations', orgId, 'vouchers', docId),
          data: {
            ...sanitizeForFirestore(v),
            id: docId,
            clientId: orgId,
            ...(auth.currentUser?.uid && !v.createdByUid ? { createdByUid: auth.currentUser.uid } : {}),
            updatedAt: completedAt,
          },
        });
      }
    }
    if (skippedFinalizedCount > 0) {
      console.warn(
        `[CloudSync] ${skippedFinalizedCount} finalized voucher(s) in ${orgId} exist outside /vouchers subcollection and cannot be created directly under Segregation of Duties rules.`
      );
    }
    for (const p of slice.pettyCashTransactions || []) {
      if (!canWriteRecordForCurrentUser(p, isAdminSession, profile, mergedCampuses)) continue;
      const pDocId = sanitizeFirestoreDocId(p?.id);
      if (isRecordTrashed(p, pDocId)) continue;
      if (pDocId && (!subP.has(pDocId) || changedPIds.has(String(p.id)))) {
        writeOps.push({
          ref: doc(db, 'organizations', orgId, 'petty_cash', pDocId),
          data: { ...sanitizeForFirestore(p), id: pDocId, clientId: orgId, updatedAt: completedAt },
        });
      }
    }
    if (isAdminSession && subA.size < finalCOA.length) {
      for (const a of finalCOA) {
        if (a?.id && !subA.has(String(a.id))) {
          writeOps.push({
            ref: doc(db, 'organizations', orgId, 'account_heads', String(a.id)),
            data: { ...sanitizeForFirestore(a), clientId: orgId, updatedAt: completedAt },
          });
        }
      }
    }
  }

  const canWriteCloud = Boolean(auth.currentUser && !profile?.readOnly && !hasFatalPermError);
  let pushedCount = 0;
  let deniedCount = 0;

  // Seed signatures ONLY from authoritative cloud subcollection reads + ops that actually committed
  for (const ds of datasets) {
    seedRecordSyncSigs(ds.orgId, 'campuses', ds.subCampuses || []);
    seedRecordSyncSigs(ds.orgId, 'vouchers', ds.subVouchers || []);
    seedRecordSyncSigs(ds.orgId, 'petty_cash', ds.subPettyCash || []);
    seedRecordSyncSigs(ds.orgId, 'account_heads', ds.accountHeads || []);
  }

  if (canWriteCloud && writeOps.length > 0) {
    const filteredOps = writeOps.filter((op) => !op.data?._isCredentialFallback);
    if (filteredOps.length > 0) {
      const res = await commitBatchedSetOpsResilient(filteredOps, (op: any) => {
        const pathParts = String(op?.ref?.path || '').split('/');
        if (pathParts.length >= 4 && pathParts[0] === 'organizations') {
          const opOrg = pathParts[1];
          const opCol = pathParts[2];
          const opId = pathParts[3];
          lastSyncedRecordSigs.set(getRecordSigKey(opOrg, opCol, opId), computeRecordSyncSignature(op.data));
        }
      });
      pushedCount = res.committed;
      deniedCount = res.denied;
    }
  }

  for (const [orgId, slice] of orgSlices.entries()) {
    // Refresh bounded snapshots/live_state (full for admins; heartbeat-only for non-admins)
    if (canWriteCloud) {
      if (isAdminSession) {
        try {
          const liveStatePayload = buildBoundedLiveStateSnapshot({
            orgId,
            updatedAt: completedAt,
            updatedBy: profile?.username || profile?.email || 'authenticated_user',
            transactions: sanitizeForFirestore(slice.transactions || []),
            campuses: sanitizeForFirestore((slice.campuses || []).filter((c: any) => !c?._isCredentialFallback)),
            pettyCashTransactions: sanitizeForFirestore(slice.pettyCashTransactions || []),
            accountHeads: sanitizeForFirestore(finalCOA),
            orgSettings: sanitizeForFirestore(localState?.orgSettings || {}),
            periods: sanitizeForFirestore(localState?.periods || []),
            reconciledBankTxIds: sanitizeForFirestore(localState?.reconciledBankTxIds || {}),
          });
          await setDoc(
            doc(db, 'organizations', orgId, 'snapshots', 'live_state'),
            liveStatePayload,
            { merge: true }
          );
        } catch {}
      } else if (pushedCount > 0) {
        await bumpLiveStateHeartbeat(orgId, `resync:${pushedCount}`);
      }
    }
  }

  const nextState = {
    ...localState,
    campuses: finalCampuses,
    transactions: finalVouchers,
    pettyCashTransactions: finalPettyCash,
    accountHeads: finalCOA,
  };

  if (pushedCount > 0) {
    lastOwnWriteStamp = Date.now();
  }
  lastAppliedCloudUpdatedAt = completedAt;
  window.__APLUS_HYDRATE_FROM_CLOUD__?.(nextState);
  syncScheduler?.markAppliedFromCloud({
    ...nextState,
    schoolClients: getStoredSchoolClients(),
  });
  await saveSnapshotToIndexedDB(nextState, false);
  broadcastLocalStateUpdate(nextState);

  const campusScopeLabel = formatCampusSyncScopeLabel(finalCampuses, Boolean(allowedSyncCampusSet));
  const summary: SubCampusSyncSummary = {
    orgsSynced: datasets.length,
    campusesSynced: finalCampuses.length,
    vouchersSynced: finalVouchers.length,
    pettyCashSynced: finalPettyCash.length,
    repairedCampusLinks,
    pushedBackToCloud: pushedCount,
    unassignedVouchers,
    unassignedPettyCash,
    hadPermissionError: deniedCount > 0 || datasets.some((d) => d.hadPermissionError),
    campusScopeLabel,
    isBranchLocked: Boolean(allowedSyncCampusSet),
    completedAt,
  };

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('aplus-subcampus-sync-complete', { detail: summary }));
    } catch {}
  }

  notify({
    status: summary.hadPermissionError ? 'sync_failed' : 'saved_to_cloud',
    lastSyncedAt: completedAt,
    lastCloudLoadAt: completedAt,
    offlinePendingCount: 0,
    indexedDbCached: true,
    message: summary.hadPermissionError
      ? `Partial sync (${campusScopeLabel} · ${summary.vouchersSynced} vouchers · ${summary.pettyCashSynced} petty cash) — some collections denied access`
      : `Synced ${campusScopeLabel} · ${summary.vouchersSynced} vouchers · ${summary.pettyCashSynced} petty cash slips (${summary.pushedBackToCloud} updated in cloud)`,
  });

  return summary;
}

export async function triggerInstantCloudSyncAndLoad(
  options?: SyncRefreshOptions
): Promise<SubCampusSyncSummary | null> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const deltaOnly = Boolean(options?.deltaOnly) && !forceRefresh;
  if (forceRefresh) {
    lastPermRetryAt = 0;
    if (auth.currentUser && (typeof navigator === 'undefined' || navigator.onLine)) {
      await auth.currentUser.getIdToken(true).catch(() => {});
    }
  }
  if (auth.currentUser && !cloudHydrated && (typeof navigator === 'undefined' || navigator.onLine)) {
    await startCrossBrowserRealtimeSync();
    if (!forceRefresh) return null;
  }
  const scheduler = ensureAutoSyncScheduler();
  const profile = getVerifiedProfile();
  if (!profile?.readOnly) {
    await scheduler.flushIfDirty();
  }
  if (deltaOnly) {
    await pullDeltaCloudUpdate({ forceSubPull: true });
    return null;
  }
  await scheduler.pullNow();
  let summary: SubCampusSyncSummary | null = null;
  if (auth.currentUser && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      summary = await syncAllRemainingSubCampusData({ forceRefresh });
    } catch (err: any) {
      console.warn('[CloudSync] Sub-campus sync retry notice:', err?.code || err?.message);
      notify({
        status: 'sync_failed',
        message: `Manual sync failed: ${err?.message || err?.code || 'Network or permission error'}`,
      });
    }
    try {
      const currentProfile = getVerifiedProfile();
      const isSuperScope = Boolean(
        currentProfile?.isSuperAdmin ||
          currentProfile?.permissionLevel === 'level_1_platform_super_admin' ||
          !currentProfile?.clientId
      );
      const cloudUsers = await fetchGlobalUsersFromCloud({
        clientId: currentProfile?.clientId || getEffectiveClientId(),
        isPlatformSuperAdmin: isSuperScope,
        uid: auth.currentUser?.uid || null,
      });
      const finalUsers = normalizeAndDeduplicateGlobalUsers(cloudUsers, currentProfile);
      syncLocalUsersCache(finalUsers);
      reconcileGlobalUsersLoginDirectory(finalUsers).catch(() => {});
      const cur = window.__APLUS_GET_CURRENT_STATE__?.();
      if (cur && window.__APLUS_HYDRATE_FROM_CLOUD__) {
        const next = { ...cur, users: finalUsers };
        window.__APLUS_HYDRATE_FROM_CLOUD__(next);
        syncScheduler?.markAppliedFromCloud({ ...next, schoolClients: getStoredSchoolClients() });
      }
      dispatchGlobalUsersSyncedEvent(finalUsers);
    } catch {}
  }
  return summary;
}

export function setAutoSyncEnabled(enabled: boolean): void {
  autoSyncEnabled = enabled;
  const scheduler = ensureAutoSyncScheduler();
  if (enabled) {
    scheduler.start();
    void scheduler.tick();
  } else {
    scheduler.stop();
  }
  notify({ autoSyncActive: enabled });
}

function cleanupSubscriptions() {
  activeUnsubscribers.forEach((unsub) => {
    try {
      unsub();
    } catch {}
  });
  activeUnsubscribers = [];
}

function isClientAdminProfile(profile: any): boolean {
  if (!profile) return false;
  const role = String(profile.role || '').trim().toLowerCase();
  const perm = String(profile.permissionLevel || '').trim().toLowerCase();
  return Boolean(
    profile.isPlatformAdmin ||
      profile.isSuperAdmin === true ||
      perm === 'level_1_platform_super_admin' ||
      perm === 'level_2_client_super_admin' ||
      perm === 'level_2_client_admin' ||
      role === 'super_admin' ||
      role === 'level_1_platform_super_admin' ||
      role === 'level_2_client_super_admin' ||
      role === 'level_2_client_admin' ||
      role.includes('client_super_admin')
  );
}

function getCampusScopedCollectionQuery(
  orgId: string,
  collectionName: string,
  campusOverride?: string | null
) {
  const colRef = collection(db, 'organizations', orgId, collectionName);
  const profile: any = getVerifiedProfile();
  if (!profile || isClientAdminProfile(profile)) return colRef;

  const ownCampusId = String(campusOverride || lastServerMembershipCampusId || profile.campusId || '').trim();
  if (!ownCampusId || ownCampusId === 'all') return colRef;

  const delegatedSource = Array.isArray(lastServerMembershipDelegatedCampusIds)
    ? lastServerMembershipDelegatedCampusIds
    : Array.isArray(profile.delegatedCampusIds)
    ? profile.delegatedCampusIds
    : [];
  const delegated = delegatedSource
    .map((c: any) => String(c || '').trim())
    .filter((c: string) => Boolean(c) && c !== 'all');
  const allowedList = Array.from(new Set([ownCampusId, ...delegated]));

  if (allowedList.length === 1) {
    return query(colRef, where('campusId', '==', allowedList[0]));
  }
  if (allowedList.length > 1 && allowedList.length <= 30) {
    return query(colRef, where('campusId', 'in', allowedList));
  }
  return colRef;
}

async function fetchOrgCollectionsFromFirestore(orgId: string, campusOverride?: string | null) {
  const canReadTrash = isClientAdminProfile(getVerifiedProfile());
  const [liveSnapRes, vouchersRes, pettyRes, campusesRes, coaRes, trashRes] = await Promise.allSettled([
    getDoc(doc(db, 'organizations', orgId, 'snapshots', 'live_state')),
    getDocs(getCampusScopedCollectionQuery(orgId, 'vouchers', campusOverride)),
    getDocs(getCampusScopedCollectionQuery(orgId, 'petty_cash', campusOverride)),
    getDocs(collection(db, 'organizations', orgId, 'campuses')),
    getDocs(collection(db, 'organizations', orgId, 'account_heads')),
    canReadTrash
      ? getDocs(collection(db, 'organizations', orgId, 'trash'))
      : Promise.resolve({ docs: [] as Array<{ id: string }> }),
  ]);

  if (liveSnapRes.status === 'rejected') console.warn(`[CloudSync] live_state read notice (${orgId}):`, liveSnapRes.reason?.message);
  if (vouchersRes.status === 'rejected') console.warn(`[CloudSync] vouchers read notice (${orgId}):`, vouchersRes.reason?.message);
  if (pettyRes.status === 'rejected') console.warn(`[CloudSync] petty_cash read notice (${orgId}):`, pettyRes.reason?.message);
  if (campusesRes.status === 'rejected') console.warn(`[CloudSync] campuses read notice (${orgId}):`, campusesRes.reason?.message);
  if (coaRes.status === 'rejected') console.warn(`[CloudSync] account_heads read notice (${orgId}):`, coaRes.reason?.message);
  if (trashRes.status === 'rejected') console.warn(`[CloudSync] trash read notice (${orgId}):`, trashRes.reason?.message);

  const remoteTrashIds = new Set(
    trashRes.status === 'fulfilled' ? trashRes.value.docs.map((d) => d.id) : []
  );
  const cloudMasterData =
    liveSnapRes.status === 'fulfilled' && liveSnapRes.value.exists()
      ? liveSnapRes.value.data()
      : null;

  const tagOrg = <T extends Record<string, any>>(item: T): T => ({
    ...item,
    clientId: item?.clientId || orgId,
  });

  const subVouchers =
    vouchersRes.status === 'fulfilled'
      ? vouchersRes.value.docs.map((d) => tagOrg({ ...d.data(), id: d.id }))
      : [];
  const subPettyCash =
    pettyRes.status === 'fulfilled'
      ? pettyRes.value.docs.map((d) => tagOrg({ ...d.data(), id: d.id }))
      : [];
  const subCampuses =
    campusesRes.status === 'fulfilled'
      ? campusesRes.value.docs.map((d) => tagOrg({ ...d.data(), id: d.id }))
      : [];
  const subCOA =
    coaRes.status === 'fulfilled'
      ? coaRes.value.docs.map((d) => ({ ...d.data(), id: d.id }))
      : [];

  const softDeletedIds = new Set<string>();
  for (const v of subVouchers) {
    if ((v as any)?.deletedAt && v?.id) softDeletedIds.add(String(v.id));
  }
  for (const p of subPettyCash) {
    if ((p as any)?.deletedAt && p?.id) softDeletedIds.add(String(p.id));
  }
  if (softDeletedIds.size > 0) {
    addPersistentTrashIds(softDeletedIds, orgId);
  }
  const trashIds = mergeTrashSets(orgId, remoteTrashIds, softDeletedIds);

  const masterVouchers = Array.isArray(cloudMasterData?.transactions)
    ? cloudMasterData.transactions.map(tagOrg)
    : [];
  const masterPettyCash = Array.isArray(cloudMasterData?.pettyCashTransactions)
    ? cloudMasterData.pettyCashTransactions.map(tagOrg)
    : [];
  const masterCampuses = Array.isArray(cloudMasterData?.campuses)
    ? cloudMasterData.campuses.map(tagOrg)
    : [];
  const masterCOA = Array.isArray(cloudMasterData?.accountHeads)
    ? cloudMasterData.accountHeads
    : [];

  const allOrgCampuses = mergeCloudCollections(masterCampuses, subCampuses, trashIds);
  const allowedCampusSet = getAllowedCampusIdsForCurrentUser(allOrgCampuses, campusOverride);

  const scopedMasterVouchers = allowedCampusSet
    ? masterVouchers.filter((v: any) => isRecordInAllowedCampuses(v, allowedCampusSet, allOrgCampuses))
    : masterVouchers;
  const scopedMasterPetty = allowedCampusSet
    ? masterPettyCash.filter((p: any) => isRecordInAllowedCampuses(p, allowedCampusSet, allOrgCampuses))
    : masterPettyCash;
  const scopedSubVouchers = allowedCampusSet
    ? subVouchers.filter((v: any) => isRecordInAllowedCampuses(v, allowedCampusSet, allOrgCampuses))
    : subVouchers;
  const scopedSubPetty = allowedCampusSet
    ? subPettyCash.filter((p: any) => isRecordInAllowedCampuses(p, allowedCampusSet, allOrgCampuses))
    : subPettyCash;

  // Treat fulfilled subcollections as authoritative over live_state snapshots so records deleted
  // by non-admins (who cannot rewrite live_state) are never resurrected from stale snapshot arrays.
  const vouchersSubAuthoritative =
    vouchersRes.status === 'fulfilled' &&
    (scopedSubVouchers.length > 0 ||
      Boolean(cloudMasterData?.snapshotOverflow) ||
      scopedMasterVouchers.length === 0 ||
      Number(cloudMasterData?.voucherCount || 0) === 0);
  const pettySubAuthoritative =
    pettyRes.status === 'fulfilled' &&
    (scopedSubPetty.length > 0 ||
      Boolean(cloudMasterData?.snapshotOverflow) ||
      scopedMasterPetty.length === 0 ||
      Number(cloudMasterData?.pettyCashCount || 0) === 0);

  const mergedVouchersInit = vouchersSubAuthoritative
    ? scopedSubVouchers.filter((v: any) => !trashIds.has(String(v?.id || '')) && !v?.deletedAt)
    : mergeCloudCollections(scopedMasterVouchers, scopedSubVouchers, trashIds);
  const mergedPettyInit = pettySubAuthoritative
    ? scopedSubPetty.filter((p: any) => !trashIds.has(String(p?.id || '')) && !p?.deletedAt)
    : mergeCloudCollections(scopedMasterPetty, scopedSubPetty, trashIds);
  let mergedCampusesList = allowedCampusSet
    ? allOrgCampuses.filter((c: any) => isCampusInAllowedSet(c, allowedCampusSet))
    : allOrgCampuses;
  let finalRawVouchers = mergedVouchersInit;
  let finalRawPetty = mergedPettyInit;

  // Non-fatal fallback: rescue older records stored in legacy top-level collections scoped by clientId
  if (
    auth.currentUser &&
    (mergedCampusesList.length === 0 || finalRawVouchers.length === 0 || finalRawPetty.length === 0)
  ) {
    const [legCampRes, legVRes, legPRes] = await Promise.allSettled([
      mergedCampusesList.length === 0
        ? getDocs(query(collection(db, 'campuses'), where('clientId', '==', orgId)))
        : Promise.resolve(null),
      finalRawVouchers.length === 0
        ? getDocs(query(collection(db, 'vouchers'), where('clientId', '==', orgId)))
        : Promise.resolve(null),
      finalRawPetty.length === 0
        ? getDocs(query(collection(db, 'petty_cash'), where('clientId', '==', orgId)))
        : Promise.resolve(null),
    ]);
    if (legCampRes.status === 'fulfilled' && legCampRes.value) {
      const legacyCampuses = legCampRes.value.docs
        .map((d) => tagOrg({ ...d.data(), id: d.id }))
        .filter((c: any) => isCampusInAllowedSet(c, allowedCampusSet));
      if (legacyCampuses.length > 0) {
        mergedCampusesList = mergeCloudCollections(mergedCampusesList, legacyCampuses, trashIds);
      }
    }
    if (legVRes.status === 'fulfilled' && legVRes.value) {
      const legacyVouchers = legVRes.value.docs
        .map((d) => tagOrg({ ...d.data(), id: d.id }))
        .filter((v: any) => isRecordInAllowedCampuses(v, allowedCampusSet, allOrgCampuses));
      const legSoftV = legacyVouchers.filter((v: any) => v?.deletedAt && v?.id).map((v: any) => String(v.id));
      if (legSoftV.length > 0) {
        legSoftV.forEach((id) => trashIds.add(id));
        addPersistentTrashIds(legSoftV, orgId);
      }
      if (legacyVouchers.length > 0) {
        finalRawVouchers = mergeCloudCollections(finalRawVouchers, legacyVouchers, trashIds);
      }
    }
    if (legPRes.status === 'fulfilled' && legPRes.value) {
      const legacyPetty = legPRes.value.docs
        .map((d) => tagOrg({ ...d.data(), id: d.id }))
        .filter((p: any) => isRecordInAllowedCampuses(p, allowedCampusSet, allOrgCampuses));
      const legSoftP = legacyPetty.filter((p: any) => p?.deletedAt && p?.id).map((p: any) => String(p.id));
      if (legSoftP.length > 0) {
        legSoftP.forEach((id) => trashIds.add(id));
        addPersistentTrashIds(legSoftP, orgId);
      }
      if (legacyPetty.length > 0) {
        finalRawPetty = mergeCloudCollections(finalRawPetty, legacyPetty, trashIds);
      }
    }
  }

  const normalizeCampusRef = <T extends Record<string, any>>(item: T): T => {
    if (!item || !item.campusId || allOrgCampuses.length === 0) return item;
    const canonical = resolveCanonicalCampusId(String(item.campusId), allOrgCampuses as any[]);
    return canonical && canonical !== item.campusId ? { ...item, campusId: canonical } : item;
  };

  const isPermErr = (res: PromiseSettledResult<any>) => {
    if (res.status !== 'rejected') return false;
    const msg = String(res.reason?.code || res.reason?.message || '').toLowerCase();
    return msg.includes('permission-denied') || msg.includes('insufficient permissions');
  };
  const hadPermissionError =
    isPermErr(liveSnapRes) ||
    isPermErr(vouchersRes) ||
    isPermErr(pettyRes) ||
    isPermErr(campusesRes);

  return {
    orgId,
    trashIds,
    cloudMasterData,
    subVouchers: scopedSubVouchers,
    subPettyCash: scopedSubPetty,
    subCampuses: allowedCampusSet
      ? subCampuses.filter((c: any) => isCampusInAllowedSet(c, allowedCampusSet))
      : subCampuses,
    hadPermissionError,
    vouchers: sortRecordsByDateDesc(finalRawVouchers).map(normalizeCampusRef),
    pettyCash: sortRecordsByDateDesc(finalRawPetty).map(normalizeCampusRef),
    campuses: mergedCampusesList,
    accountHeads: mergeCloudCollections(masterCOA, subCOA, trashIds),
  };
}

/**
 * Starts real-time subscriptions and loads authoritative global cloud records for active tenant.
 */
async function startCrossBrowserRealtimeSync(): Promise<void> {
  const profileForKey = getVerifiedProfile();
  const uidForKey = auth.currentUser?.uid || profileForKey?.uid || '';
  const clientForKey = profileForKey?.clientId || 'client-aplus';
  const userKey = uidForKey ? `${uidForKey}:${clientForKey}` : '';

  if (userKey && activeSyncUserKey && activeSyncUserKey !== userKey) {
    resetSessionSyncCursors();
  }
  if (userKey && syncInFlightPromise && syncInFlightKey === userKey) {
    return syncInFlightPromise;
  }

  const runPromise = runCrossBrowserRealtimeSyncInternal(userKey);
  syncInFlightKey = userKey;
  syncInFlightPromise = runPromise;
  try {
    await runPromise;
  } finally {
    if (syncInFlightPromise === runPromise) {
      syncInFlightPromise = null;
      syncInFlightKey = '';
    }
  }
}

async function runCrossBrowserRealtimeSyncInternal(userKey: string) {
  const syncGen = ++activeSyncGeneration;
  cleanupSubscriptions();
  if (userKey) activeSyncUserKey = userKey;
  notify({ status: 'connecting', message: 'Connecting to Authoritative Cloud Datastore...' });

  try {
    // 1. Initial local cache check for instant render
    const idbCached = await loadSnapshotFromIndexedDB();
    if (syncGen !== activeSyncGeneration) return;
    if (idbCached?.state) {
      const sanitizedCachedState = {
        ...idbCached.state,
        ...(Array.isArray(idbCached.state.users)
          ? { users: normalizeAndDeduplicateGlobalUsers(idbCached.state.users) }
          : {}),
      };
      window.__APLUS_HYDRATE_FROM_CLOUD__?.(sanitizedCachedState);
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      window.__APLUS_MARK_CLOUD_READY__?.();
      notify({
        status: 'offline',
        indexedDbCached: true,
        message: 'Offline Mode — Operating on local offline cache',
      });
      return;
    }

    if (!auth.currentUser) {
      window.__APLUS_MARK_CLOUD_READY__?.();
      notify({
        status: 'idle',
        indexedDbCached: true,
        message: 'Portal secured. Please sign in with registered institutional credentials to connect.',
      });
      return;
    }

    const profile = getVerifiedProfile();
    let clientId = profile?.clientId || 'client-aplus';
    const isSuperSession = Boolean(
      profile?.isSuperAdmin ||
        profile?.permissionLevel === 'level_1_platform_super_admin' ||
        !profile?.clientId
    );

    const hydrateLockedCampusFallback = async (targetOrgId: string, baseCampuses: any[], fallbackCampusId?: string) => {
      const targetCid = String(fallbackCampusId || profile?.campusId || '').trim();
      if (!targetCid || targetCid === 'all' || !auth.currentUser) return baseCampuses;
      const canonTarget = baseCampuses.length > 0 ? resolveCanonicalCampusId(targetCid, baseCampuses) : targetCid;
      const hasLockedCampus = baseCampuses.some(
        (c: any) => String(c?.id) === targetCid || String(c?.id) === String(canonTarget)
      );
      if (hasLockedCampus) return baseCampuses;
      try {
        const credSnap = await getDoc(doc(db, 'campus_credentials', targetCid));
        if (credSnap.exists()) {
          const cd = credSnap.data();
          return [
            ...baseCampuses,
            {
              id: targetCid,
              code: String(cd?.campusCode || targetCid),
              name: String(cd?.campusName || profile?.campusName || targetCid),
              clientId: String(cd?.clientId || targetOrgId),
              isMainCampus: Boolean(cd?.isMainCampus),
              status: 'active',
              _isCredentialFallback: true,
            },
          ];
        }
      } catch {}
      return baseCampuses;
    };

    notify({ status: 'synchronizing', message: `Loading global records for ${clientId}...` });

    // Ensure organization root document exists (admin-only write under firestore.rules)
    if (isClientAdminProfile(profile)) {
      try {
        await setDoc(
          doc(db, 'organizations', clientId),
          {
            id: clientId,
            status: 'active',
            migrationStatus: 'ready',
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      } catch {}
    }

    // Load active school clients registry
    let registeredClients: any[] = getStoredSchoolClients() || [];
    try {
      const clientsSnap = await getDoc(doc(db, 'system_state', 'school_clients_registry'));
      if (clientsSnap.exists() && Array.isArray(clientsSnap.data()?.clients)) {
        registeredClients = clientsSnap.data().clients;
        saveStoredSchoolClients(registeredClients);
      }
    } catch {}

    if (syncGen !== activeSyncGeneration) return;

    // Proactively hydrate authoritative server membership scope for non-admins before first read/listener
    let serverMembershipCampusId: string | undefined = lastServerMembershipCampusId;
    if (!isSuperSession && !isClientAdminProfile(profile) && auth.currentUser) {
      const srvBoot = await fetchAndCacheServerMembershipScope();
      if (srvBoot.campusId) serverMembershipCampusId = srvBoot.campusId;
      if (srvBoot.clientId && srvBoot.clientId !== clientId) {
        console.warn(`[CloudSync] Switching org read from '${clientId}' to server membership clientId '${srvBoot.clientId}'`);
        clientId = srvBoot.clientId;
      }
    }

    // 2. Fetch authoritative master live snapshot + subcollections (and multi-client orgs for Level 1 Super Admin)
    const userQueryScope = {
      clientId,
      isPlatformSuperAdmin: isSuperSession,
      uid: auth.currentUser?.uid || null,
    };
    let [primaryOrgData, cloudGlobalUsers] = await Promise.all([
      fetchOrgCollectionsFromFirestore(clientId, serverMembershipCampusId),
      fetchGlobalUsersFromCloud(userQueryScope).catch(() => [] as GlobalUserRecord[]),
    ]);

    if (syncGen !== activeSyncGeneration) return;

    // Retry with refreshed ID token AND check authoritative server membership clientId/campusId/delegatedCampusIds if permission-denied occurred
    if (primaryOrgData.hadPermissionError && auth.currentUser) {
      await auth.currentUser.getIdToken(true).catch(() => {});
      const srvRetry = await fetchAndCacheServerMembershipScope();
      serverMembershipCampusId = srvRetry.campusId || lastServerMembershipCampusId;
      if (srvRetry.clientId && srvRetry.clientId !== clientId) {
        console.warn(`[CloudSync] Switching org read from '${clientId}' to server membership clientId '${srvRetry.clientId}'`);
        clientId = srvRetry.clientId;
      }
      await new Promise((resolve) => setTimeout(resolve, 800));
      if (syncGen !== activeSyncGeneration) return;
      primaryOrgData = await fetchOrgCollectionsFromFirestore(clientId, serverMembershipCampusId);
      if (syncGen !== activeSyncGeneration) return;
    }

    // Never mark empty data as hydrated when Firestore rejected reads due to permissions
    if (
      primaryOrgData.hadPermissionError &&
      primaryOrgData.campuses.length === 0 &&
      primaryOrgData.vouchers.length === 0 &&
      primaryOrgData.pettyCash.length === 0
    ) {
      // Even while retrying permissions, hydrate locked campus metadata from campus_credentials so UI shows campus code
      const curForFallback = window.__APLUS_GET_CURRENT_STATE__?.() || idbCached?.state || {};
      const withFallbackCampus = await hydrateLockedCampusFallback(
        clientId,
        Array.isArray(curForFallback.campuses) ? curForFallback.campuses : [],
        serverMembershipCampusId
      );
      if (withFallbackCampus.length > (Array.isArray(curForFallback.campuses) ? curForFallback.campuses.length : 0)) {
        window.__APLUS_HYDRATE_FROM_CLOUD__?.({ ...curForFallback, campuses: withFallbackCampus });
      }
      notify({
        status: 'sync_failed',
        message: `Waiting for campus access authorization (${clientId})...`,
      });
      setTimeout(() => {
        if (auth.currentUser && syncGen === activeSyncGeneration) {
          void startCrossBrowserRealtimeSync();
        }
      }, 2500);
      return;
    }

    let extraOrgDatasets: Array<Awaited<ReturnType<typeof fetchOrgCollectionsFromFirestore>>> = [];
    if (isSuperSession) {
      const prelimLocal = window.__APLUS_GET_CURRENT_STATE__?.() || idbCached?.state || {};
      const otherOrgIds = collectAuthorizedOrgIds(
        profile,
        clientId,
        isSuperSession,
        registeredClients,
        prelimLocal
      ).filter((id) => id && id !== clientId);
      if (otherOrgIds.length > 0) {
        const settled = await Promise.allSettled(
          otherOrgIds.map((oid) => fetchOrgCollectionsFromFirestore(oid))
        );
        extraOrgDatasets = settled
          .filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof fetchOrgCollectionsFromFirestore>>> => r.status === 'fulfilled')
          .map((r) => r.value);
      }
    }

    if (syncGen !== activeSyncGeneration) return;

    activeTrashIds = mergeTrashSets(clientId, primaryOrgData.trashIds);
    const cloudMasterData = primaryOrgData.cloudMasterData;
    if (cloudMasterData?.updatedAt) {
      lastAppliedCloudUpdatedAt = String(cloudMasterData.updatedAt);
    }

    const localState = window.__APLUS_GET_CURRENT_STATE__?.() || idbCached?.state || {};

    let mergedCampuses = primaryOrgData.campuses;
    let mergedTransactions = primaryOrgData.vouchers;
    let mergedPettyCash = primaryOrgData.pettyCash;
    let mergedCOA = primaryOrgData.accountHeads;

    for (const extra of extraOrgDatasets) {
      mergedCampuses = mergeCloudCollections(mergedCampuses, extra.campuses, extra.trashIds);
      mergedTransactions = sortRecordsByDateDesc(
        mergeCloudCollections(mergedTransactions, extra.vouchers, extra.trashIds)
      );
      mergedPettyCash = sortRecordsByDateDesc(
        mergeCloudCollections(mergedPettyCash, extra.pettyCash, extra.trashIds)
      );
      if (mergedCOA.length === 0 && extra.accountHeads.length > 0) {
        mergedCOA = extra.accountHeads;
      }
    }

    const hasNewResetEpoch =
      Boolean(cloudMasterData?.dataResetEpoch) &&
      Number(cloudMasterData?.dataResetEpoch) > lastSeenDataResetEpoch;

    // Merge cloud + non-trashed local records (unless cloud signaled a newer zero-data reset epoch)
    // so a single partial cloud doc never discards unsynced entries cached in this browser.
    const cleanLocalCampuses = (Array.isArray(localState.campuses) ? localState.campuses : []).filter(
      (c: any) => !c?._isCredentialFallback
    );
    const scopeCampuses = [...cleanLocalCampuses, ...mergedCampuses].filter(
      (c: any) => !c?.clientId || c.clientId === clientId
    );
    const scopeCampusIds = new Set(scopeCampuses.map((c: any) => String(c?.id || '')));
    const belongsToLocalScope = (rec: any): boolean => {
      if (isSuperSession) return true;
      if (!rec?.clientId || rec.clientId === clientId) return true;
      if (rec.clientId === 'client-aplus' && clientId !== 'client-aplus' && rec?.campusId && scopeCampusIds.size > 0) {
        return scopeCampusIds.has(String(resolveCanonicalCampusId(String(rec.campusId), scopeCampuses)));
      }
      return false;
    };

    // Drain queued offline writes before reconciling local cache against authoritative cloud data
    await drainOfflineOutbox().catch(() => 0);
    const bootPendingOutboxIds = await getPendingOutboxTargetIds();
    const bootNowMs = Date.now();
    const bootCleanDatasets = [primaryOrgData, ...extraOrgDatasets].filter(
      (ds) => !ds.hadPermissionError
    );
    const bootCleanOrgIds = new Set<string>(bootCleanDatasets.map((ds) => ds.orgId));
    const bootCloudVIdsByOrg = new Map<string, Set<string>>();
    const bootCloudPIdsByOrg = new Map<string, Set<string>>();
    for (const ds of bootCleanDatasets) {
      const vIds = new Set<string>();
      for (const v of ds.vouchers) {
        const id = String(v?.id || '');
        if (id) {
          vIds.add(id);
          const safe = sanitizeFirestoreDocId(id);
          if (safe) vIds.add(safe);
        }
      }
      bootCloudVIdsByOrg.set(ds.orgId, vIds);
      const pIds = new Set<string>();
      for (const p of ds.pettyCash) {
        const id = String(p?.id || '');
        if (id) {
          pIds.add(id);
          const safe = sanitizeFirestoreDocId(id);
          if (safe) pIds.add(safe);
        }
      }
      bootCloudPIdsByOrg.set(ds.orgId, pIds);
    }

    const keepBootLocalRecord = (
      rec: any,
      cloudIdsByOrg: Map<string, Set<string>>
    ): boolean => {
      const rawId = String(rec?.id || '');
      if (!rawId) return false;
      const safeId = sanitizeFirestoreDocId(rawId) || rawId;
      const recOrg = String(rec?.clientId || clientId);
      if (!bootCleanOrgIds.has(recOrg)) return true;
      const orgCloudIds = cloudIdsByOrg.get(recOrg);
      if (orgCloudIds?.has(rawId) || orgCloudIds?.has(safeId)) return true;
      if (bootPendingOutboxIds.has(rawId) || bootPendingOutboxIds.has(safeId)) return true;
      if (isRecentlyModifiedLocalRecord(rec, bootNowMs)) return true;
      return false;
    };

    const allowedBootSet = getAllowedCampusIdsForCurrentUser(
      scopeCampuses,
      serverMembershipCampusId || lastServerMembershipCampusId
    );
    const scopedLocalCampuses = allowedBootSet
      ? cleanLocalCampuses.filter((c: any) => belongsToLocalScope(c) && isCampusInAllowedSet(c, allowedBootSet))
      : cleanLocalCampuses.filter(belongsToLocalScope);
    const scopedLocalTx = (Array.isArray(localState.transactions) ? localState.transactions : []).filter((rec: any) =>
      belongsToLocalScope(rec) &&
      (!allowedBootSet || isRecordInAllowedCampuses(rec, allowedBootSet, scopeCampuses)) &&
      keepBootLocalRecord(rec, bootCloudVIdsByOrg)
    );
    const scopedLocalPc = (Array.isArray(localState.pettyCashTransactions) ? localState.pettyCashTransactions : []).filter((rec: any) =>
      belongsToLocalScope(rec) &&
      (!allowedBootSet || isRecordInAllowedCampuses(rec, allowedBootSet, scopeCampuses)) &&
      keepBootLocalRecord(rec, bootCloudPIdsByOrg)
    );

    let finalCampuses = hasNewResetEpoch
      ? mergedCampuses
      : mergeCloudCollections(scopedLocalCampuses, mergedCampuses, activeTrashIds);

    // Hydrate missing campus metadata from campus_credentials for branch-locked users AND Level 2 org owners
    const isLevel2Session = !isSuperSession && isLevel2OwnerProfile(profile);
    if (isLevel2Session && auth.currentUser) {
      finalCampuses = await resolveCampusMetadataFromCredentials(
        clientId,
        finalCampuses,
        true,
        false,
        serverMembershipCampusId || profile?.campusId,
        registeredClients,
        profile?.campusName
      );
    } else if (
      profile?.campusId &&
      profile.campusId !== 'all' &&
      auth.currentUser
    ) {
      const targetCid = String(profile.campusId);
      const canonTarget =
        finalCampuses.length > 0 ? resolveCanonicalCampusId(targetCid, finalCampuses) : targetCid;
      const hasLockedCampus = finalCampuses.some(
        (c: any) => String(c?.id) === targetCid || String(c?.id) === String(canonTarget)
      );
      if (!hasLockedCampus) {
        try {
          const credSnap = await getDoc(doc(db, 'campus_credentials', targetCid));
          if (credSnap.exists()) {
            const cd = credSnap.data();
            finalCampuses = [
              ...finalCampuses,
              {
                id: targetCid,
                code: String(cd?.campusCode || targetCid),
                name: String(cd?.campusName || profile.campusName || targetCid),
                clientId: String(cd?.clientId || clientId),
                isMainCampus: Boolean(cd?.isMainCampus),
                status: 'active',
                _isCredentialFallback: true,
              },
            ];
          }
        } catch {}
      }
    }

    const finalTransactions = hasNewResetEpoch
      ? mergedTransactions
      : sortRecordsByDateDesc(mergeCloudCollections(scopedLocalTx, mergedTransactions, activeTrashIds));
    const finalPettyCash = hasNewResetEpoch
      ? mergedPettyCash
      : sortRecordsByDateDesc(mergeCloudCollections(scopedLocalPc, mergedPettyCash, activeTrashIds));
    finalCampuses = recomputeCampusPettyBalances(
      finalCampuses,
      finalPettyCash,
      clientId,
      !primaryOrgData.hadPermissionError
    );
    const rawFinalCOA = mergedCOA.length > 0 ? mergedCOA : localState.accountHeads || [];

    const coaMergeResult = mergeOfficial157ChartOfAccounts(rawFinalCOA);
    const finalCOA = coaMergeResult.merged;

    if (cloudMasterData?.dataResetEpoch) {
      lastSeenDataResetEpoch = Number(cloudMasterData.dataResetEpoch) || 0;
    }

    const finalUsers = mergeUsersWithCloud(cloudGlobalUsers, localState.users || []);

    const finalState = {
      ...localState,
      campuses: finalCampuses,
      transactions: finalTransactions,
      pettyCashTransactions: finalPettyCash,
      accountHeads: finalCOA,
      users: finalUsers,
      activityLogs: Array.isArray(cloudMasterData?.activityLogs)
        ? cloudMasterData.activityLogs
        : localState.activityLogs || [],
      reconciledBankTxIds:
        cloudMasterData?.reconciledBankTxIds && typeof cloudMasterData.reconciledBankTxIds === 'object'
          ? cloudMasterData.reconciledBankTxIds
          : localState.reconciledBankTxIds || {},
      backupSnapshots: Array.isArray(cloudMasterData?.backupSnapshots)
        ? cloudMasterData.backupSnapshots
        : localState.backupSnapshots || [],
      orgSettings: cloudMasterData?.orgSettings || localState.orgSettings,
      periods: cloudMasterData?.periods || localState.periods,
    };

    window.__APLUS_HYDRATE_FROM_CLOUD__?.(finalState);
    syncLocalUsersCache(finalUsers);
    reconcileGlobalUsersLoginDirectory(finalUsers).catch(() => {});
    dispatchGlobalUsersSyncedEvent(finalUsers);
    await saveSnapshotToIndexedDB(finalState, false);

    // Repair/backfill subcollections across PRIMARY and ALL EXTRA organizations/sub-campuses
    // Admins backfill campuses/COA too; non-admins only upload missing draft/pending vouchers & petty cash.
    const isAdminBoot = isClientAdminProfile(profile);
    if (auth.currentUser && !profile?.readOnly && !primaryOrgData.hadPermissionError) {
      const allDatasets = [primaryOrgData, ...extraOrgDatasets];
      const backfillOps: Array<{ ref: any; data: any }> = [];
      const healIso = new Date().toISOString();
      const queuedKeySet = new Set<string>();
      const enqueueBackfill = (oid: string, col: string, item: any) => {
        if (!item?.id || item?._isCredentialFallback) return;
        if (!isAdminBoot && (col === 'campuses' || col === 'account_heads')) return;
        if ((col === 'vouchers' || col === 'petty_cash') && !canWriteRecordForCurrentUser(item, isAdminBoot, profile, finalCampuses)) return;
        if (col === 'vouchers' && isImmutableFinalizedVoucherStatus(item.status)) return;
        const docId = sanitizeFirestoreDocId(item.id);
        if (!docId) return;
        if (isRecordTrashed(item, docId)) return;
        const k = `${oid}:${col}:${docId}`;
        if (queuedKeySet.has(k)) return;
        queuedKeySet.add(k);
        backfillOps.push({
          ref: doc(db, 'organizations', oid, col, docId),
          data: {
            ...sanitizeForFirestore(item),
            id: docId,
            clientId: oid,
            ...(col === 'vouchers' && auth.currentUser?.uid && !item.createdByUid
              ? { createdByUid: auth.currentUser.uid }
              : {}),
            updatedAt: item.updatedAt || healIso,
          },
        });
      };

      const subVByOrg = new Map<string, Set<string>>();
      const subPByOrg = new Map<string, Set<string>>();
      const subCByOrg = new Map<string, Set<string>>();

      for (const ds of allDatasets) {
        const oid = ds.orgId;
        const subVSet = new Set(ds.subVouchers.map((v: any) => String(v.id)));
        const subPSet = new Set(ds.subPettyCash.map((p: any) => String(p.id)));
        const subCSet = new Set(ds.subCampuses.map((c: any) => String(c.id)));
        subVByOrg.set(oid, subVSet);
        subPByOrg.set(oid, subPSet);
        subCByOrg.set(oid, subCSet);

        for (const v of ds.vouchers) {
          if (v?.id && !subVSet.has(String(v.id))) enqueueBackfill(oid, 'vouchers', v);
        }
        for (const p of ds.pettyCash) {
          if (p?.id && !subPSet.has(String(p.id))) enqueueBackfill(oid, 'petty_cash', p);
        }
        if (isAdminBoot) {
          for (const c of ds.campuses) {
            if (c?.id && !subCSet.has(String(c.id))) enqueueBackfill(oid, 'campuses', c);
          }
        }
      }

      // If this browser holds records that cloud did not return (e.g. legacy local-only entries), upload them so other browsers see them
      const localSlices = buildOrgScopedStateSlices(
        {
          campuses: finalCampuses,
          transactions: finalTransactions,
          pettyCashTransactions: finalPettyCash,
        },
        clientId,
        isSuperSession,
        registeredClients
      );
      for (const [oid, slice] of localSlices.entries()) {
        const subVSet = subVByOrg.get(oid) || new Set<string>();
        const subPSet = subPByOrg.get(oid) || new Set<string>();
        const subCSet = subCByOrg.get(oid) || new Set<string>();
        if (isAdminBoot) {
          for (const c of slice.campuses || []) {
            if (c?.id && !subCSet.has(String(c.id))) enqueueBackfill(oid, 'campuses', c);
          }
        }
        for (const v of slice.transactions || []) {
          if (v?.id && !subVSet.has(String(v.id))) enqueueBackfill(oid, 'vouchers', v);
        }
        for (const p of slice.pettyCashTransactions || []) {
          if (p?.id && !subPSet.has(String(p.id))) enqueueBackfill(oid, 'petty_cash', p);
        }
      }

      if (backfillOps.length > 0) {
        const touchedOrgs = Array.from(new Set(Array.from(queuedKeySet).map((k) => k.split(':')[0])));
        void commitBatchedSetOpsResilient(backfillOps)
          .then((res) => {
            if (res.committed > 0) {
              return Promise.all(
                touchedOrgs.map((oid) => bumpLiveStateHeartbeat(oid, `backfill:${res.committed}`))
              );
            }
            return [];
          })
          .catch((bfErr: any) => {
            console.warn('[CloudSync] Local-to-cloud backfill failed:', bfErr?.code || bfErr?.message);
          });
      }
    }

    // Backfill missing official 157 Chart of Accounts heads into Firestore (admin-only write)
    if (isAdminBoot && primaryOrgData.accountHeads.length < OFFICIAL_157_CHART_OF_ACCOUNTS.length && auth.currentUser) {
      void importAll157ChartOfAccountsToCloud({
        clientId,
        includeAllOrganizations: false,
        existingAccountHeads: finalCOA,
      }).catch(() => {});
    }

    // Seed delta record signature cache from BOTH subcollections and hydrated snapshot records
    // so subsequent auto-saves only push genuinely modified/new entries (never re-writing immutable Posted records).
    lastSyncedRecordSigs.clear();
    for (const ds of [primaryOrgData, ...extraOrgDatasets]) {
      seedRecordSyncSigs(ds.orgId, 'vouchers', ds.vouchers);
      seedRecordSyncSigs(ds.orgId, 'petty_cash', ds.pettyCash);
      seedRecordSyncSigs(ds.orgId, 'campuses', ds.campuses);
      seedRecordSyncSigs(ds.orgId, 'account_heads', ds.accountHeads);
    }

    cloudHydrated = true;
    window.__APLUS_MARK_CLOUD_READY__?.();
    ensureAutoSyncScheduler().markHydratedFromCloud({
      ...finalState,
      schoolClients: getStoredSchoolClients(),
    });
    ensureAutoSyncScheduler().start();

    const bootScopeLabel = formatCampusSyncScopeLabel(
      finalCampuses,
      Boolean(allowedBootSet)
    );
    notify({
      status: 'saved_to_cloud',
      lastSyncedAt: new Date().toISOString(),
      lastCloudLoadAt: new Date().toISOString(),
      offlinePendingCount: 0,
      indexedDbCached: true,
      message: `Auto-Sync Active (1s) · ${finalTransactions.length} vouchers · ${bootScopeLabel} · ${finalCOA.length} COA · ${finalUsers.length} users`,
    });

    if (!auth.currentUser || syncGen !== activeSyncGeneration) {
      return;
    }

    // 3. REAL-TIME ON-SNAPSHOT LISTENERS for cross-device & cross-terminal synchronization (<1s)
    // 3A. Live Trash Listener (admin-only under firestore.rules so non-admins never hit permission-denied)
    if (isAdminBoot) {
      const unsubTrash = onSnapshot(
        collection(db, 'organizations', clientId, 'trash'),
        (snap) => {
          activeTrashIds = mergeTrashSets(clientId, new Set(snap.docs.map((d) => d.id)));
          const cur = window.__APLUS_GET_CURRENT_STATE__?.();
          if (cur && activeTrashIds.size > 0) {
            const nextTx = (cur.transactions || []).filter((t: any) => !activeTrashIds.has(String(t?.id)));
            const nextPc = (cur.pettyCashTransactions || []).filter((p: any) => !activeTrashIds.has(String(p?.id)));
            const nextCamp = (cur.campuses || []).filter((c: any) => !activeTrashIds.has(String(c?.id)));
            if (
              nextTx.length !== (cur.transactions || []).length ||
              nextPc.length !== (cur.pettyCashTransactions || []).length ||
              nextCamp.length !== (cur.campuses || []).length
            ) {
              const next = { ...cur, transactions: nextTx, pettyCashTransactions: nextPc, campuses: nextCamp };
              window.__APLUS_HYDRATE_FROM_CLOUD__?.(next);
              syncScheduler?.markAppliedFromCloud({ ...next, schoolClients: getStoredSchoolClients() });
            }
          }
        },
        (err) => console.warn('Trash onSnapshot notice:', err.message)
      );
      activeUnsubscribers.push(unsubTrash);
    }

    // 3B. Master Live Snapshot Listener
    const unsubMaster = onSnapshot(
      doc(db, 'organizations', clientId, 'snapshots', 'live_state'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        if (!data) return;
        const remoteResetEpoch = Number(data.dataResetEpoch || 0);
        const hasNewResetEpoch = remoteResetEpoch > lastSeenDataResetEpoch;
        // Skip echo of our own immediate local write
        if (
          !hasNewResetEpoch &&
          Date.now() - lastOwnWriteStamp < 1200 &&
          data.updatedAt === lastAppliedCloudUpdatedAt
        ) {
          return;
        }
        if (data.updatedAt) {
          lastAppliedCloudUpdatedAt = String(data.updatedAt);
        }
        if (hasNewResetEpoch) {
          lastSeenDataResetEpoch = remoteResetEpoch;
          clearOperationalLocalStorage();
          void clearAllRecentVoucherSearches();
        }
        const needsOverflowSubPull =
          !hasNewResetEpoch &&
          (Boolean(data.snapshotOverflow) ||
            Boolean(data.lastEntityChange) ||
            (Number(data.voucherCount) || 0) > (Array.isArray(data.transactions) ? data.transactions.length : 0) ||
            (Number(data.pettyCashCount) || 0) > (Array.isArray(data.pettyCashTransactions) ? data.pettyCashTransactions.length : 0));

        if (needsOverflowSubPull && Date.now() - lastOverflowPullAt > 1500) {
          lastOverflowPullAt = Date.now();
          lastSubcollectionPullAt = Date.now();
          void fetchOrgCollectionsFromFirestore(clientId, lastServerMembershipCampusId || serverMembershipCampusId)
            .then(async (fresh) => {
              const latestCur = window.__APLUS_GET_CURRENT_STATE__?.();
              if (!latestCur) return;
              activeTrashIds = mergeTrashSets(clientId, fresh.trashIds);
              const pendingOutboxIds = await getPendingOutboxTargetIds();
              const pullNowMs = Date.now();
              const canPruneFresh = !fresh.hadPermissionError && pullNowMs - lastOwnWriteStamp > 10000;
              const freshVIds = new Set<string>();
              const freshPIds = new Set<string>();
              if (canPruneFresh) {
                for (const v of fresh.vouchers) {
                  const id = String(v?.id || '');
                  if (id) {
                    freshVIds.add(id);
                    const safe = sanitizeFirestoreDocId(id);
                    if (safe) freshVIds.add(safe);
                  }
                }
                for (const p of fresh.pettyCash) {
                  const id = String(p?.id || '');
                  if (id) {
                    freshPIds.add(id);
                    const safe = sanitizeFirestoreDocId(id);
                    if (safe) freshPIds.add(safe);
                  }
                }
              }
              const removedFreshV = new Set<string>();
              const removedFreshP = new Set<string>();
              if (canPruneFresh) {
                for (const t of latestCur.transactions || []) {
                  const tid = String(t?.id || '');
                  const tDocId = sanitizeFirestoreDocId(tid) || tid;
                  if (
                    tid &&
                    (!t?.clientId || t.clientId === clientId) &&
                    !freshVIds.has(tid) &&
                    !freshVIds.has(tDocId) &&
                    !pendingOutboxIds.has(tid) &&
                    !pendingOutboxIds.has(tDocId) &&
                    !isRecentlyModifiedLocalRecord(t, pullNowMs)
                  ) {
                    removedFreshV.add(tid);
                    lastSyncedRecordSigs.delete(getRecordSigKey(clientId, 'vouchers', tDocId));
                  }
                }
                for (const p of latestCur.pettyCashTransactions || []) {
                  const pid = String(p?.id || '');
                  const pDocId = sanitizeFirestoreDocId(pid) || pid;
                  if (
                    pid &&
                    (!p?.clientId || p.clientId === clientId) &&
                    !freshPIds.has(pid) &&
                    !freshPIds.has(pDocId) &&
                    !pendingOutboxIds.has(pid) &&
                    !pendingOutboxIds.has(pDocId) &&
                    !isRecentlyModifiedLocalRecord(p, pullNowMs)
                  ) {
                    removedFreshP.add(pid);
                    lastSyncedRecordSigs.delete(getRecordSigKey(clientId, 'petty_cash', pDocId));
                  }
                }
              }
              const refCamp = [...(latestCur.campuses || []), ...(fresh.campuses || [])];
              const allowedLiveSet = getAllowedCampusIdsForCurrentUser(
                refCamp,
                lastServerMembershipCampusId || serverMembershipCampusId
              );
              const rawCurCamp = latestCur.campuses || [];
              const nextCampRaw = fresh.campuses.length > 0
                ? mergeCloudCollections(
                    allowedLiveSet ? rawCurCamp.filter((c: any) => isCampusInAllowedSet(c, allowedLiveSet)) : rawCurCamp,
                    allowedLiveSet ? fresh.campuses.filter((c: any) => isCampusInAllowedSet(c, allowedLiveSet)) : fresh.campuses,
                    activeTrashIds
                  )
                : allowedLiveSet
                ? rawCurCamp.filter((c: any) => isCampusInAllowedSet(c, allowedLiveSet))
                : rawCurCamp;
              const nextTx = sortRecordsByDateDesc(
                mergeCloudCollections(
                  allowedLiveSet
                    ? (latestCur.transactions || []).filter((t: any) => isRecordInAllowedCampuses(t, allowedLiveSet, refCamp))
                    : latestCur.transactions || [],
                  allowedLiveSet
                    ? fresh.vouchers.filter((t: any) => isRecordInAllowedCampuses(t, allowedLiveSet, refCamp))
                    : fresh.vouchers,
                  activeTrashIds,
                  removedFreshV
                )
              );
              const nextPc = sortRecordsByDateDesc(
                mergeCloudCollections(
                  allowedLiveSet
                    ? (latestCur.pettyCashTransactions || []).filter((p: any) => isRecordInAllowedCampuses(p, allowedLiveSet, refCamp))
                    : latestCur.pettyCashTransactions || [],
                  allowedLiveSet
                    ? fresh.pettyCash.filter((p: any) => isRecordInAllowedCampuses(p, allowedLiveSet, refCamp))
                    : fresh.pettyCash,
                  activeTrashIds,
                  removedFreshP
                )
              );
              const nextCamp = recomputeCampusPettyBalances(
                nextCampRaw,
                nextPc,
                clientId,
                !fresh.hadPermissionError
              );
              const nextMerged = {
                ...latestCur,
                campuses: nextCamp,
                transactions: nextTx,
                pettyCashTransactions: nextPc,
                accountHeads: mergeOfficial157ChartOfAccounts(
                  fresh.accountHeads.length > 0 ? fresh.accountHeads : latestCur.accountHeads
                ).merged,
                activityLogs: Array.isArray(data.activityLogs) ? data.activityLogs : latestCur.activityLogs,
                reconciledBankTxIds:
                  data.reconciledBankTxIds && typeof data.reconciledBankTxIds === 'object'
                    ? data.reconciledBankTxIds
                    : latestCur.reconciledBankTxIds,
                backupSnapshots: Array.isArray(data.backupSnapshots)
                  ? data.backupSnapshots
                  : latestCur.backupSnapshots,
                orgSettings: data.orgSettings || latestCur.orgSettings,
                periods: Array.isArray(data.periods) && data.periods.length > 0 ? data.periods : latestCur.periods,
              };
              seedRecordSyncSigs(clientId, 'vouchers', fresh.vouchers);
              seedRecordSyncSigs(clientId, 'petty_cash', fresh.pettyCash);
              seedRecordSyncSigs(clientId, 'campuses', fresh.campuses);
              window.__APLUS_HYDRATE_FROM_CLOUD__?.(nextMerged);
              syncScheduler?.markAppliedFromCloud({
                ...nextMerged,
                schoolClients: getStoredSchoolClients(),
              });
              notify({
                status: 'saved_to_cloud',
                lastSyncedAt: new Date().toISOString(),
                lastCloudLoadAt: new Date().toISOString(),
                message: `Realtime sync: ${nextTx.length} vouchers loaded`,
              });
            })
            .catch(() => {});
          return;
        }

        const cur = window.__APLUS_GET_CURRENT_STATE__?.();
        if (cur) {
          const rawHeads =
            Array.isArray(data.accountHeads) && data.accountHeads.length > 0
              ? data.accountHeads
              : cur.accountHeads;
          const refMasterCampuses = [
            ...(Array.isArray(data.campuses) ? data.campuses : []),
            ...(Array.isArray(cur.campuses) ? cur.campuses : []),
          ];
          const allowedMasterSet = getAllowedCampusIdsForCurrentUser(
            refMasterCampuses,
            lastServerMembershipCampusId || serverMembershipCampusId
          );
          const scopedDataCampuses = Array.isArray(data.campuses)
            ? allowedMasterSet
              ? data.campuses.filter((c: any) => isCampusInAllowedSet(c, allowedMasterSet))
              : data.campuses
            : [];
          const scopedCurCampuses = Array.isArray(cur.campuses)
            ? allowedMasterSet
              ? cur.campuses.filter((c: any) => isCampusInAllowedSet(c, allowedMasterSet))
              : cur.campuses
            : [];
          const nextCampuses = hasNewResetEpoch
            ? scopedDataCampuses
            : scopedDataCampuses.length > 0
            ? mergeCloudCollections(scopedDataCampuses, scopedCurCampuses, activeTrashIds)
            : scopedCurCampuses;
          const normMasterRef = <T extends Record<string, any>>(item: T): T => {
            if (!item || !item.campusId || refMasterCampuses.length === 0) {
              return item;
            }
            const canon = resolveCanonicalCampusId(String(item.campusId), refMasterCampuses as any[]);
            return canon && canon !== item.campusId ? { ...item, campusId: canon } : item;
          };
          const scopedDataTx = Array.isArray(data.transactions)
            ? allowedMasterSet
              ? data.transactions.filter((t: any) => isRecordInAllowedCampuses(t, allowedMasterSet, refMasterCampuses))
              : data.transactions
            : [];
          const scopedCurTx = Array.isArray(cur.transactions)
            ? allowedMasterSet
              ? cur.transactions.filter((t: any) => isRecordInAllowedCampuses(t, allowedMasterSet, refMasterCampuses))
              : cur.transactions
            : [];
          const nextTransactions = hasNewResetEpoch
            ? scopedDataTx
            : scopedDataTx.length > 0
            ? sortRecordsByDateDesc(mergeCloudCollections(scopedDataTx, scopedCurTx, activeTrashIds)).map(normMasterRef)
            : scopedCurTx;
          const scopedDataPc = Array.isArray(data.pettyCashTransactions)
            ? allowedMasterSet
              ? data.pettyCashTransactions.filter((p: any) => isRecordInAllowedCampuses(p, allowedMasterSet, refMasterCampuses))
              : data.pettyCashTransactions
            : [];
          const scopedCurPc = Array.isArray(cur.pettyCashTransactions)
            ? allowedMasterSet
              ? cur.pettyCashTransactions.filter((p: any) => isRecordInAllowedCampuses(p, allowedMasterSet, refMasterCampuses))
              : cur.pettyCashTransactions
            : [];
          const nextPettyCash = hasNewResetEpoch
            ? scopedDataPc
            : scopedDataPc.length > 0
            ? sortRecordsByDateDesc(mergeCloudCollections(scopedDataPc, scopedCurPc, activeTrashIds)).map(normMasterRef)
            : scopedCurPc;

          const nextCampusesBalanced = recomputeCampusPettyBalances(
            nextCampuses,
            nextPettyCash,
            clientId,
            hasNewResetEpoch
          );

          const nextState = {
            ...cur,
            transactions: nextTransactions,
            campuses: nextCampusesBalanced,
            pettyCashTransactions: nextPettyCash,
            accountHeads: mergeOfficial157ChartOfAccounts(rawHeads).merged,
            activityLogs: Array.isArray(data.activityLogs) ? data.activityLogs : cur.activityLogs,
            reconciledBankTxIds:
              data.reconciledBankTxIds && typeof data.reconciledBankTxIds === 'object'
                ? data.reconciledBankTxIds
                : cur.reconciledBankTxIds,
            backupSnapshots: Array.isArray(data.backupSnapshots)
              ? data.backupSnapshots
              : cur.backupSnapshots,
            orgSettings: data.orgSettings || cur.orgSettings,
            periods: Array.isArray(data.periods) && data.periods.length > 0 ? data.periods : cur.periods,
          };
          if (!hasNewResetEpoch) {
            seedRecordSyncSigs(clientId, 'vouchers', scopedDataTx);
            seedRecordSyncSigs(clientId, 'petty_cash', scopedDataPc);
            seedRecordSyncSigs(clientId, 'campuses', scopedDataCampuses);
          }
          window.__APLUS_HYDRATE_FROM_CLOUD__?.(nextState);
          syncScheduler?.markAppliedFromCloud({
            ...nextState,
            schoolClients: getStoredSchoolClients(),
          });
          notify({
            status: 'saved_to_cloud',
            lastSyncedAt: new Date().toISOString(),
            lastCloudLoadAt: new Date().toISOString(),
            message: hasNewResetEpoch
              ? 'Zero-data production reset synced across browsers'
              : 'Realtime update loaded from cloud datastore',
          });
        }
      },
      (err) => {
        console.warn('Master onSnapshot notice:', err.message);
        schedulePermissionRecovery('live_state', err);
      }
    );
    activeUnsubscribers.push(unsubMaster);

    // 3C. Vouchers Real-Time Listener (merges incremental docs & canonicalizes campusId)
    const normalizeListenerItem = (raw: any, campusesList: any[], fallbackOrgId: string) => {
      const rawCid = String(raw?.campusId || '').trim();
      const canonCid =
        rawCid && campusesList.length > 0 ? resolveCanonicalCampusId(rawCid, campusesList) : rawCid;
      return {
        ...raw,
        ...(canonCid ? { campusId: canonCid } : {}),
        clientId: raw?.clientId || fallbackOrgId,
      };
    };

    const listenOrgIds = isSuperSession
      ? Array.from(new Set([clientId, ...extraOrgDatasets.map((d) => d.orgId)]))
      : [clientId];

    for (const listenOrgId of listenOrgIds) {
      const unsubVouchers = onSnapshot(
        getCampusScopedCollectionQuery(listenOrgId, 'vouchers', serverMembershipCampusId),
        (snap) => {
          const cur = window.__APLUS_GET_CURRENT_STATE__?.();
          const cList = cur?.campuses || [];
          const rawDocs = snap.docs.map((d) => normalizeListenerItem({ ...d.data(), id: d.id }, cList, listenOrgId));
          const softDeletedIds = rawDocs
            .filter((v: any) => Boolean(v?.deletedAt) && v?.id)
            .map((v: any) => String(v.id));
          if (softDeletedIds.length > 0) {
            addPersistentTrashIds(softDeletedIds, listenOrgId);
          }
          const updated = rawDocs.filter((v: any) => !activeTrashIds.has(v.id) && !v.deletedAt);
          const removedIds = new Set([
            ...snap
              .docChanges()
              .filter((c) => c.type === 'removed')
              .map((c) => c.doc.id),
            ...softDeletedIds,
          ]);
          if ((updated.length > 0 || removedIds.size > 0) && cur) {
            seedRecordSyncSigs(listenOrgId, 'vouchers', updated);
            removedIds.forEach((id) => lastSyncedRecordSigs.delete(getRecordSigKey(listenOrgId, 'vouchers', id)));
            const merged = sortRecordsByDateDesc(
              mergeCloudCollections(cur.transactions || [], updated, activeTrashIds, removedIds)
            );
            const next = { ...cur, transactions: merged };
            window.__APLUS_HYDRATE_FROM_CLOUD__?.(next);
            syncScheduler?.markAppliedFromCloud({ ...next, schoolClients: getStoredSchoolClients() });
            if (removedIds.size > 0) {
              void saveSnapshotToIndexedDB(next, false);
            }
            notify({
              status: 'saved_to_cloud',
              lastSyncedAt: new Date().toISOString(),
              lastCloudLoadAt: new Date().toISOString(),
              message: `Realtime sync: ${merged.length} vouchers loaded`,
            });
          }
        },
        (err) => {
          console.warn('Vouchers onSnapshot notice:', err.message);
          schedulePermissionRecovery('vouchers', err);
        }
      );
      activeUnsubscribers.push(unsubVouchers);

      // 3D. Petty Cash Real-Time Listener (merges incremental docs & canonicalizes campusId)
      const unsubPetty = onSnapshot(
        getCampusScopedCollectionQuery(listenOrgId, 'petty_cash', serverMembershipCampusId),
        (snap) => {
          const cur = window.__APLUS_GET_CURRENT_STATE__?.();
          const cList = cur?.campuses || [];
          const rawDocs = snap.docs.map((d) => normalizeListenerItem({ ...d.data(), id: d.id }, cList, listenOrgId));
          const softDeletedIds = rawDocs
            .filter((p: any) => Boolean(p?.deletedAt) && p?.id)
            .map((p: any) => String(p.id));
          if (softDeletedIds.length > 0) {
            addPersistentTrashIds(softDeletedIds, listenOrgId);
          }
          const updated = rawDocs.filter((p: any) => !activeTrashIds.has(p.id) && !p.deletedAt);
          const removedIds = new Set([
            ...snap
              .docChanges()
              .filter((c) => c.type === 'removed')
              .map((c) => c.doc.id),
            ...softDeletedIds,
          ]);
          if ((updated.length > 0 || removedIds.size > 0) && cur) {
            seedRecordSyncSigs(listenOrgId, 'petty_cash', updated);
            removedIds.forEach((id) => lastSyncedRecordSigs.delete(getRecordSigKey(listenOrgId, 'petty_cash', id)));
            const merged = sortRecordsByDateDesc(
              mergeCloudCollections(cur.pettyCashTransactions || [], updated, activeTrashIds, removedIds)
            );
            const balancedCampuses = recomputeCampusPettyBalances(
              cur.campuses || [],
              merged,
              listenOrgId,
              !snap.metadata.fromCache
            );
            const next = { ...cur, campuses: balancedCampuses, pettyCashTransactions: merged };
            window.__APLUS_HYDRATE_FROM_CLOUD__?.(next);
            syncScheduler?.markAppliedFromCloud({ ...next, schoolClients: getStoredSchoolClients() });
            if (removedIds.size > 0) {
              void saveSnapshotToIndexedDB(next, false);
            }
          }
        },
        (err) => {
          console.warn('Petty cash onSnapshot notice:', err.message);
          schedulePermissionRecovery('petty_cash', err);
        }
      );
      activeUnsubscribers.push(unsubPetty);

      // 3E. Campuses Real-Time Listener (merges incremental docs cleanly)
      if (listenOrgId !== clientId) {
        const unsubExtraCampuses = onSnapshot(
          collection(db, 'organizations', listenOrgId, 'campuses'),
          (snap) => {
            const updated = snap.docs
              .map((d) => ({ ...d.data(), id: d.id, clientId: (d.data() as any)?.clientId || listenOrgId }))
              .filter((c: any) => !activeTrashIds.has(c.id));
            const cur = window.__APLUS_GET_CURRENT_STATE__?.();
            if (updated.length > 0 && cur) {
              const merged = mergeCloudCollections(cur.campuses || [], updated, activeTrashIds);
              const next = { ...cur, campuses: merged };
              window.__APLUS_HYDRATE_FROM_CLOUD__?.(next);
              syncScheduler?.markAppliedFromCloud({ ...next, schoolClients: getStoredSchoolClients() });
            }
          },
          (err) => console.warn('Extra campuses onSnapshot notice:', err.message)
        );
        activeUnsubscribers.push(unsubExtraCampuses);
      }
    }

    // 3E. Primary Campuses Real-Time Listener (merges incremental docs cleanly)
    const unsubCampuses = onSnapshot(
      collection(db, 'organizations', clientId, 'campuses'),
      (snap) => {
        const rawUpdatedCampuses = snap.docs
          .map((d) => ({ ...d.data(), id: d.id, clientId: (d.data() as any)?.clientId || clientId }))
          .filter((c: any) => !activeTrashIds.has(c.id));
        const cur = window.__APLUS_GET_CURRENT_STATE__?.();
        const allowedCampListenerSet = getAllowedCampusIdsForCurrentUser(
          [...rawUpdatedCampuses, ...(cur?.campuses || [])],
          lastServerMembershipCampusId || serverMembershipCampusId
        );
        const updated = allowedCampListenerSet
          ? rawUpdatedCampuses.filter((c: any) => isCampusInAllowedSet(c, allowedCampListenerSet))
          : rawUpdatedCampuses;
        const removedIds = new Set(
          snap
            .docChanges()
            .filter((c) => c.type === 'removed')
            .map((c) => c.doc.id)
        );
        if ((updated.length > 0 || removedIds.size > 0) && cur) {
          const curScopedCamp = allowedCampListenerSet
            ? (cur.campuses || []).filter((c: any) => isCampusInAllowedSet(c, allowedCampListenerSet))
            : cur.campuses || [];
          const merged = mergeCloudCollections(
            curScopedCamp,
            updated,
            activeTrashIds,
            removedIds
          );
          const next = { ...cur, campuses: merged };
          window.__APLUS_HYDRATE_FROM_CLOUD__?.(next);
          syncScheduler?.markAppliedFromCloud({ ...next, schoolClients: getStoredSchoolClients() });
        }
      },
      (err) => {
        console.warn('Campuses onSnapshot notice:', err.message);
        schedulePermissionRecovery('campuses', err);
      }
    );
    activeUnsubscribers.push(unsubCampuses);

    // 3F. Chart of Accounts Real-Time Listener
    const unsubCOA = onSnapshot(
      collection(db, 'organizations', clientId, 'account_heads'),
      (snap) => {
        const updated = snap.docs
          .map((d) => ({ ...d.data(), id: d.id }))
          .filter((a: any) => !activeTrashIds.has(a.id));
        const hasRemovals = snap.docChanges().some((c) => c.type === 'removed');
        if (updated.length > 0 || hasRemovals) {
          const cur = window.__APLUS_GET_CURRENT_STATE__?.();
          if (cur) {
            const mergedHeads = mergeOfficial157ChartOfAccounts(updated as any[]).merged;
            const next = { ...cur, accountHeads: mergedHeads };
            window.__APLUS_HYDRATE_FROM_CLOUD__?.(next);
            syncScheduler?.markAppliedFromCloud({ ...next, schoolClients: getStoredSchoolClients() });
          }
        }
      },
      (err) => console.warn('COA onSnapshot notice:', err.message)
    );
    activeUnsubscribers.push(unsubCOA);

    // 3G. Global School Clients Registry Real-Time Listener
    const unsubClients = subscribeSchoolClientsFromCloud(() => {
      if (typeof window !== 'undefined') {
        try {
          window.dispatchEvent(new Event('aplus-clients-updated'));
        } catch {}
      }
      notify({ lastCloudLoadAt: new Date().toISOString() });
    });
    activeUnsubscribers.push(unsubClients);

    // 3H. Global Users Real-Time Listener (scoped to tenant/uid for non-super users)
    const unsubGlobalUsers = subscribeToGlobalUsersFromCloud(
      (cloudList) => {
        const merged = mergeUsersWithCloud(cloudList, []);
        syncLocalUsersCache(merged);
        const cur = window.__APLUS_GET_CURRENT_STATE__?.();
        if (cur) {
          const next = { ...cur, users: merged };
          window.__APLUS_HYDRATE_FROM_CLOUD__?.(next);
          syncScheduler?.markAppliedFromCloud({ ...next, schoolClients: getStoredSchoolClients() });
        }
        dispatchGlobalUsersSyncedEvent(merged);
        notify({ lastCloudLoadAt: new Date().toISOString() });
      },
      {
        clientId,
        isPlatformSuperAdmin: isSuperSession,
        uid: auth.currentUser?.uid || null,
      }
    );
    activeUnsubscribers.push(unsubGlobalUsers);

  } catch (err: any) {
    console.error('Realtime sync initiation error:', err);
    window.__APLUS_MARK_CLOUD_READY__?.();
    notify({
      status: 'sync_failed',
      message: `Synchronization failed: ${formatSyncErrorMessage(err, 'Cannot load tenant cloud records')}`,
    });
  }
}

function mergeUsersWithCloud(cloudUsers: GlobalUserRecord[], _localUsers: any[]): GlobalUserRecord[] {
  return normalizeAndDeduplicateGlobalUsers(cloudUsers || [], getVerifiedProfile());
}

function syncLocalUsersCache(usersList: any[]) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const clean = (usersList || []).map((u) => {
      const copy = { ...u };
      delete copy.password;
      return copy;
    });
    localStorage.setItem('ams_users_v5_clean', JSON.stringify(clean));
  } catch {}
}

// ============================================================================
// COMPATIBILITY HELPERS FOR EXISTING APP CALLS
// ============================================================================

export async function pushMasterCloudSnapshot(systemState: any): Promise<void> {
  const fullState = window.__APLUS_GET_CURRENT_STATE__?.() || systemState;
  await saveSnapshotToIndexedDB(fullState, !navigator.onLine);
  try {
    await syncAllRemainingSubCampusData();
  } catch (err: any) {
    notify({
      status: 'sync_failed',
      message: `Synchronization failed: ${err.message || 'Batch commit failed'}`,
    });
  }
}

export async function pushMasterCloudSnapshotLegacy(systemState: any): Promise<void> {
  const fullState = window.__APLUS_GET_CURRENT_STATE__?.() || systemState;
  await saveSnapshotToIndexedDB(fullState, !navigator.onLine);
  const clientId = getEffectiveClientId();

  const isAdmin = isClientAdminProfile(getVerifiedProfile());
  try {
    notify({ status: 'synchronizing', message: 'Saving master records to Cloud...' });
    const ops: Array<{ ref: any; data: any }> = [];

    if (isAdmin) {
      for (const c of fullState?.campuses || []) {
        if (c?.id) {
          const targetOrg = getEffectiveClientId(c);
          ops.push({
            ref: doc(db, `organizations/${targetOrg}/campuses`, String(c.id)),
            data: { ...sanitizeForFirestore(c), clientId: targetOrg },
          });
        }
      }
    }

    for (const v of fullState?.transactions || []) {
      if (v?.id) {
        const targetOrg = getEffectiveClientId(v) || clientId;
        ops.push({
          ref: doc(db, `organizations/${targetOrg}/vouchers`, String(v.id)),
          data: {
            ...sanitizeForFirestore(v),
            clientId: targetOrg,
            ...(auth.currentUser?.uid && !v.createdByUid ? { createdByUid: auth.currentUser.uid } : {}),
          },
        });
      }
    }

    for (const p of fullState?.pettyCashTransactions || []) {
      if (p?.id) {
        const targetOrg = getEffectiveClientId(p) || clientId;
        ops.push({
          ref: doc(db, `organizations/${targetOrg}/petty_cash`, String(p.id)),
          data: { ...sanitizeForFirestore(p), clientId: targetOrg },
        });
      }
    }

    await commitBatchedSetOpsResilient(ops);
    await saveSnapshotToIndexedDB(fullState, false);

    notify({
      status: 'saved_to_cloud',
      lastSyncedAt: new Date().toISOString(),
      message: `Saved to cloud (${fullState?.transactions?.length || 0} Vouchers)`,
    });
  } catch (err: any) {
    notify({
      status: 'sync_failed',
      message: `Synchronization failed: ${err.message || 'Batch commit failed'}`,
    });
  }
}

export async function pullMasterCloudSnapshot(): Promise<any | null> {
  await startCrossBrowserRealtimeSync();
  return window.__APLUS_GET_CURRENT_STATE__?.() || null;
}

export async function saveChecklistStateToCloud(checklistData: any): Promise<void> {
  const clientId = getEffectiveClientId();
  try {
    await setDoc(
      doc(db, `organizations/${clientId}/settings`, 'checklist_state'),
      { data: sanitizeForFirestore(checklistData), updatedAt: new Date().toISOString() },
      { merge: true }
    );
  } catch {}
}

export async function loadChecklistStateFromCloud(): Promise<any | null> {
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDoc(doc(db, `organizations/${clientId}/settings`, 'checklist_state'));
    return snap.exists() ? snap.data()?.data : null;
  } catch {
    return null;
  }
}

export async function fetchCloudAuditLogs(): Promise<any[]> {
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDocs(collection(db, `organizations/${clientId}/audit`));
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  } catch {
    return [];
  }
}

export async function saveCashReconciliationToCloud(record: any): Promise<void> {
  if (!record?.id) return;
  const clientId = getEffectiveClientId(record);
  try {
    await setDoc(
      doc(db, `organizations/${clientId}/cash_reconciliations`, String(record.id)),
      { ...sanitizeForFirestore(record), clientId, updatedAt: new Date().toISOString() },
      { merge: true }
    );
  } catch {}
}

export async function fetchCashReconciliationsFromCloud(): Promise<any[]> {
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDocs(collection(db, `organizations/${clientId}/cash_reconciliations`));
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  } catch {
    return [];
  }
}

export async function saveDepartmentBudgetsToCloud(budgets: Record<string, number>): Promise<void> {
  const clientId = getEffectiveClientId();
  try {
    await setDoc(
      doc(db, `organizations/${clientId}/settings`, 'department_budgets'),
      { budgets: sanitizeForFirestore(budgets), updatedAt: new Date().toISOString() },
      { merge: true }
    );
  } catch {}
}

export async function loadDepartmentBudgetsFromCloud(): Promise<Record<string, number> | null> {
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDoc(doc(db, `organizations/${clientId}/settings`, 'department_budgets'));
    return snap.exists() ? snap.data()?.budgets : null;
  } catch {
    return null;
  }
}

export async function saveErpStateToCloud(erpState: any): Promise<void> {
  const clientId = getEffectiveClientId();
  try {
    await setDoc(
      doc(db, `organizations/${clientId}/settings`, 'erp_suite_state'),
      { state: sanitizeForFirestore(erpState), updatedAt: new Date().toISOString() },
      { merge: true }
    );
  } catch {}
}

export async function loadErpStateFromCloud(): Promise<any | null> {
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDoc(doc(db, `organizations/${clientId}/settings`, 'erp_suite_state'));
    return snap.exists() ? snap.data()?.state : null;
  } catch {
    return null;
  }
}

export async function saveVisibilityConfigToCloud(config: any): Promise<void> {
  const clientId = getEffectiveClientId();
  try {
    await setDoc(
      doc(db, `organizations/${clientId}/settings`, 'visibility_config'),
      { config: sanitizeForFirestore(config), updatedAt: new Date().toISOString() },
      { merge: true }
    );
  } catch {}
}

export async function loadVisibilityConfigFromCloud(): Promise<any | null> {
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDoc(doc(db, `organizations/${clientId}/settings`, 'visibility_config'));
    return snap.exists() ? snap.data()?.config : null;
  } catch {
    return null;
  }
}

export async function wipeAllCloudCollectionsToZero(): Promise<void> {
  lastOwnWriteStamp = Date.now();
  const report = await wipeOperationalDataPreserveCoreStructure();
  lastSeenDataResetEpoch = report.dataResetEpoch;
  lastAppliedCloudUpdatedAt = report.executedAt;
  const cur = window.__APLUS_GET_CURRENT_STATE__?.();
  if (cur && syncScheduler) {
    syncScheduler.markHydratedFromCloud({
      ...cur,
      schoolClients: getStoredSchoolClients(),
    });
  }
  notify({
    status: 'saved_to_cloud',
    lastSyncedAt: report.executedAt,
    lastCloudLoadAt: report.executedAt,
    offlinePendingCount: 0,
    message: `Production zero-data reset complete (${report.organizationsPreserved} orgs, ${report.mainCampusesPreserved} main campuses, ${report.globalUsersPreserved} global users preserved, ${report.accountHeadsImported} COA active)`,
  });
}

export async function deleteCampusFromCloud(campusId: string): Promise<void> {
  if (window.__APLUS_CLOUD_SYNC__?.deleteCampus) {
    await window.__APLUS_CLOUD_SYNC__.deleteCampus(campusId);
  }
}

export async function saveSignatureConfigToCloud(config: any): Promise<void> {
  const clientId = getEffectiveClientId();
  try {
    await setDoc(
      doc(db, `organizations/${clientId}/settings`, 'signatures_config'),
      { config: sanitizeForFirestore(config), updatedAt: new Date().toISOString() },
      { merge: true }
    );
  } catch {}
}

export async function loadSignatureConfigFromCloud(): Promise<any | null> {
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDoc(doc(db, `organizations/${clientId}/settings`, 'signatures_config'));
    return snap.exists() ? snap.data()?.config : null;
  } catch {
    return null;
  }
}

export async function saveCampusReportBrandingToCloud(brandingMap: Record<string, any>): Promise<void> {
  const clientId = getEffectiveClientId();
  try {
    await setDoc(
      doc(db, `organizations/${clientId}/settings`, 'campus_report_branding'),
      { branding: sanitizeForFirestore(brandingMap), updatedAt: new Date().toISOString() },
      { merge: true }
    );
  } catch {}
}

export async function loadCampusReportBrandingFromCloud(): Promise<Record<string, any> | null> {
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDoc(doc(db, `organizations/${clientId}/settings`, 'campus_report_branding'));
    return snap.exists() ? (snap.data()?.branding || null) : null;
  } catch {
    return null;
  }
}

export async function saveRecurringVouchersToCloud(data: any): Promise<void> {
  const clientId = getEffectiveClientId();
  try {
    await setDoc(
      doc(db, `organizations/${clientId}/settings`, 'recurring_vouchers'),
      { data: sanitizeForFirestore(data), updatedAt: new Date().toISOString() },
      { merge: true }
    );
  } catch {}
}

export async function loadRecurringVouchersFromCloud(): Promise<any | null> {
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDoc(doc(db, `organizations/${clientId}/settings`, 'recurring_vouchers'));
    return snap.exists() ? snap.data()?.data : null;
  } catch {
    return null;
  }
}

export async function saveMultiSchoolRegistryToCloud(data: any): Promise<void> {
  try {
    await setDoc(
      doc(db, 'system_state', 'school_clients_registry'),
      { clients: sanitizeForFirestore(data), updatedAt: new Date().toISOString() },
      { merge: true }
    );
  } catch {}
}

export async function loadMultiSchoolRegistryFromCloud(): Promise<any | null> {
  try {
    const snap = await getDoc(doc(db, 'system_state', 'school_clients_registry'));
    return snap.exists() ? snap.data()?.clients : null;
  } catch {
    return null;
  }
}

export async function syncVoucher(voucher: any): Promise<void> {
  if (window.__APLUS_CLOUD_SYNC__?.syncVoucher) {
    await window.__APLUS_CLOUD_SYNC__.syncVoucher(voucher);
    return;
  }
  if (!voucher?.id) return;
  const clientId = getEffectiveClientId(voucher);
  const path = `organizations/${clientId}/vouchers/${String(voucher.id)}`;
  await setDoc(doc(db, path), {
    ...sanitizeForFirestore(voucher),
    clientId,
    updatedAt: new Date().toISOString(),
  }, { merge: true });
}

export function autoSaveMasterState(state: any): void {
  if (window.__APLUS_CLOUD_SYNC__?.autoSaveMasterState) {
    window.__APLUS_CLOUD_SYNC__.autoSaveMasterState(state);
    return;
  }
  pushMasterCloudSnapshot(state).catch(() => {});
}

export async function saveFiscalPeriodLocksToCloud(locksMap: Record<string, any>): Promise<boolean> {
  if (!auth.currentUser) return false;
  const clientId = getEffectiveClientId();
  try {
    await setDoc(
      doc(db, `organizations/${clientId}/settings`, 'fiscal_period_locks'),
      {
        locks: sanitizeForFirestore(locksMap || {}),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('Could not save fiscal period locks to Firestore:', err);
    return false;
  }
}

export async function loadFiscalPeriodLocksFromCloud(): Promise<Record<string, any> | null> {
  if (!auth.currentUser) return null;
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDoc(doc(db, `organizations/${clientId}/settings`, 'fiscal_period_locks'));
    return snap.exists() && snap.data()?.locks && typeof snap.data()?.locks === 'object'
      ? snap.data()?.locks
      : null;
  } catch {
    return null;
  }
}

export async function saveBankReconciliationBatchesToCloud(batches: any[]): Promise<boolean> {
  if (!auth.currentUser) return false;
  const clientId = getEffectiveClientId();
  try {
    await setDoc(
      doc(db, `organizations/${clientId}/settings`, 'bank_reconciliation_batches'),
      {
        batches: sanitizeForFirestore((batches || []).slice(0, 50)),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('Could not save bank reconciliation batches to Firestore:', err);
    return false;
  }
}

export async function loadBankReconciliationBatchesFromCloud(): Promise<any[] | null> {
  if (!auth.currentUser) return null;
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDoc(doc(db, `organizations/${clientId}/settings`, 'bank_reconciliation_batches'));
    return snap.exists() && Array.isArray(snap.data()?.batches)
      ? snap.data()?.batches
      : null;
  } catch {
    return null;
  }
}

export async function saveFiscalYearClosingsToCloud(
  closings: Record<string, any>
): Promise<boolean> {
  if (!auth.currentUser) return false;
  const clientId = getEffectiveClientId();
  try {
    await setDoc(
      doc(db, `organizations/${clientId}/settings`, 'fiscal_year_closings'),
      {
        closings: sanitizeForFirestore(closings || {}),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('Could not save fiscal year closings to Firestore:', err);
    return false;
  }
}

export async function loadFiscalYearClosingsFromCloud(): Promise<Record<string, any> | null> {
  if (!auth.currentUser) return null;
  const clientId = getEffectiveClientId();
  try {
    const snap = await getDoc(doc(db, `organizations/${clientId}/settings`, 'fiscal_year_closings'));
    return snap.exists() && snap.data()?.closings && typeof snap.data()?.closings === 'object'
      ? snap.data()?.closings
      : null;
  } catch (err) {
    console.warn('Could not load fiscal year closings from Firestore:', err);
    return null;
  }
}

