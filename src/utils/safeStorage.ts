export const BACKUP_SNAPSHOTS_KEY = 'ams_backup_snapshots_v1';
export const LAST_AUTO_BACKUP_KEY = 'ams_last_automatic_ledger_backup';

const DEFAULT_SNAPSHOT_BUDGET_BYTES = 1_250_000; // ~1.25 MB max so snapshots never starve primary ledger data
const MAX_PERSISTED_SNAPSHOTS = 3;

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    Boolean(e.message && e.message.toLowerCase().includes('quota'))
  );
}

/**
 * Reclaims localStorage space by removing disposable backup caches when primary
 * ledger keys hit browser storage quota.
 */
export function reclaimBackupStorageSpace(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(LAST_AUTO_BACKUP_KEY);
  } catch {}

  try {
    const raw = window.localStorage.getItem(BACKUP_SNAPSHOTS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length <= 1) {
      window.localStorage.removeItem(BACKUP_SNAPSHOTS_KEY);
      return;
    }
    // Keep only the single newest snapshot (or clear completely on retry if still tight)
    window.localStorage.setItem(BACKUP_SNAPSHOTS_KEY, JSON.stringify(parsed.slice(0, 1)));
  } catch {
    try {
      window.localStorage.removeItem(BACKUP_SNAPSHOTS_KEY);
    } catch {}
  }
}

/**
 * Safely writes to localStorage without ever throwing QuotaExceededError or crashing React renders.
 * For primary ledger keys, automatically evicts disposable backup caches and retries once on quota error.
 */
export function safeLocalStorageSet(key: string, value: string): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (err) {
    if (
      isQuotaExceededError(err) &&
      key !== BACKUP_SNAPSHOTS_KEY &&
      key !== LAST_AUTO_BACKUP_KEY
    ) {
      reclaimBackupStorageSpace();
      try {
        window.localStorage.setItem(key, value);
        return true;
      } catch (retryErr) {
        console.warn(`LocalStorage write skipped for "${key}" due to quota:`, retryErr);
        return false;
      }
    }
    console.warn(`LocalStorage write failed for "${key}":`, err);
    return false;
  }
}

/**
 * Serializes backup payloads compactly (without indentation whitespace) to reduce storage footprint.
 */
export function buildCompactBackupJson(payload: unknown): string {
  return JSON.stringify(payload);
}

/**
 * Persists backup snapshots within a strict byte & count budget, pruning oldest entries
 * first so 'ams_backup_snapshots_v1' can never trigger an unhandled QuotaExceededError.
 */
export function persistBackupSnapshotsQuotaSafe<
  T extends { id?: string; jsonData?: string }
>(
  key: string,
  snapshots: T[],
  maxBytes: number = DEFAULT_SNAPSHOT_BUDGET_BYTES
): T[] {
  if (!Array.isArray(snapshots)) return [];
  const capped = snapshots.slice(0, MAX_PERSISTED_SNAPSHOTS);

  // Shrink copy for storage while trying progressively smaller subsets until under budget & quota
  const tryWrite = (list: T[]): boolean => {
    const serialized = JSON.stringify(list);
    if (serialized.length > maxBytes && list.length > 0) {
      return false;
    }
    if (typeof window === 'undefined' || !window.localStorage) return true;
    try {
      window.localStorage.setItem(key, serialized);
      return true;
    } catch {
      return false;
    }
  };

  // Compact pretty-printed legacy snapshots before measuring
  const compacted: T[] = capped.map((snap) => {
    if (!snap || typeof snap.jsonData !== 'string') return snap;
    const trimmed = snap.jsonData.trim();
    if (trimmed.includes('\n')) {
      try {
        return { ...snap, jsonData: JSON.stringify(JSON.parse(trimmed)) };
      } catch {
        return snap;
      }
    }
    return snap;
  });

  for (let count = compacted.length; count >= 1; count--) {
    const slice = compacted.slice(0, count);
    if (tryWrite(slice)) {
      return slice;
    }
  }

  // Fallback: free LAST_AUTO_BACKUP and retry single newest snapshot
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(LAST_AUTO_BACKUP_KEY);
    } catch {}
    if (compacted.length > 0 && tryWrite(compacted.slice(0, 1))) {
      return compacted.slice(0, 1);
    }
    // Last-resort metadata-only fallback (drops raw jsonData from persisted snapshot history)
    const metadataOnly = compacted.map((s) => ({ ...s, jsonData: '' }));
    try {
      window.localStorage.setItem(key, JSON.stringify(metadataOnly));
      return metadataOnly;
    } catch {
      try {
        window.localStorage.removeItem(key);
      } catch {}
    }
  }

  return compacted.slice(0, 1);
}
