export const APP_BUILD_ID_STORAGE_KEY = 'aplus_app_build_id';
const HARD_REFRESH_GUARD_KEY = 'aplus_hard_refresh_guard_v1';
const CACHE_BUST_PARAM = '_cb';

const STALE_LOCAL_CACHE_PREFIXES = [
  'ams_auto_backup_',
  'ams_backup_snapshots_',
  'aplus_sync_cache_',
  'aplus_temp_',
  'aplus_report_cache_',
  'workbox-',
];

export interface ClearBrowserCachesResult {
  cachesDeleted: number;
  swUnregistered: number;
  staleKeysRemoved: number;
}

export async function clearBrowserCaches(options?: {
  clearSessionStorage?: boolean;
  clearStaleLocalKeys?: boolean;
}): Promise<ClearBrowserCachesResult> {
  const clearSession = options?.clearSessionStorage !== false;
  const clearStaleLocal = options?.clearStaleLocalKeys !== false;
  let cachesDeleted = 0;
  let swUnregistered = 0;
  let staleKeysRemoved = 0;

  // 1. Delete all CacheStorage buckets (Workbox/PWA/HTTP asset caches)
  try {
    if (typeof window !== 'undefined' && 'caches' in window && window.caches) {
      const names = await window.caches.keys();
      await Promise.all(
        names.map(async (name) => {
          try {
            const removed = await window.caches.delete(name);
            if (removed) cachesDeleted += 1;
          } catch {
            // Ignore individual cache deletion errors
          }
        })
      );
    }
  } catch {
    // Ignore CacheStorage errors in restricted iframes
  }

  // 2. Unregister any stale Service Workers so old JS bundles are never served again
  try {
    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      typeof navigator.serviceWorker.getRegistrations === 'function'
    ) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (reg) => {
          try {
            const ok = await reg.unregister();
            if (ok) swUnregistered += 1;
          } catch {
            // Ignore unregister errors
          }
        })
      );
    }
  } catch {
    // Ignore SW errors in restricted iframes
  }

  // 3. Remove stale cached snapshot keys without wiping active auth or user preferences
  if (clearStaleLocal) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const toRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const key = window.localStorage.key(i);
          if (!key) continue;
          if (STALE_LOCAL_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
            toRemove.push(key);
          }
        }
        for (const key of toRemove) {
          try {
            window.localStorage.removeItem(key);
            staleKeysRemoved += 1;
          } catch {
            // Ignore storage removal errors
          }
        }
      }
    } catch {
      // Ignore localStorage access errors
    }
  }

  // 4. Clear stale session cache keys (preserve loop guard so we never infinite-reload)
  if (clearSession) {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        const guardVal = window.sessionStorage.getItem(HARD_REFRESH_GUARD_KEY);
        window.sessionStorage.clear();
        if (guardVal) {
          window.sessionStorage.setItem(HARD_REFRESH_GUARD_KEY, guardVal);
        }
      }
    } catch {
      // Ignore sessionStorage errors
    }
  }

  return { cachesDeleted, swUnregistered, staleKeysRemoved };
}

export function performHardReload(buildId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.set(CACHE_BUST_PARAM, String(buildId || Date.now().toString(36)));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}

export function stripCacheBustParamFromUrl(): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(CACHE_BUST_PARAM)) return;
    url.searchParams.delete(CACHE_BUST_PARAM);
    window.history.replaceState(window.history.state, '', url.toString());
  } catch {
    // Ignore URL manipulation errors
  }
}

export async function clearCacheAndHardReload(buildId?: string): Promise<void> {
  await clearBrowserCaches({ clearSessionStorage: true, clearStaleLocalKeys: true });
  if (buildId) {
    try {
      window.localStorage.setItem(APP_BUILD_ID_STORAGE_KEY, buildId);
    } catch {}
  }
  performHardReload(buildId);
}

export async function runStartupCacheBustAndHardRefresh(
  currentBuildId: string
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  // Clean up any ?_cb= query parameter left over from a previous hard refresh
  stripCacheBustParamFromUrl();

  const normalizedBuildId = String(currentBuildId || '').trim();
  if (!normalizedBuildId) return false;

  let storedBuildId = '';
  try {
    storedBuildId = window.localStorage.getItem(APP_BUILD_ID_STORAGE_KEY) || '';
  } catch {
    return false;
  }

  let alreadyRefreshedForBuild = false;
  try {
    alreadyRefreshedForBuild =
      window.sessionStorage.getItem(HARD_REFRESH_GUARD_KEY) === normalizedBuildId;
  } catch {}

  // If browser previously opened an older cached build, wipe all SW/CacheStorage caches and hard refresh once
  if (storedBuildId && storedBuildId !== normalizedBuildId && !alreadyRefreshedForBuild) {
    try {
      window.sessionStorage.setItem(HARD_REFRESH_GUARD_KEY, normalizedBuildId);
      window.localStorage.setItem(APP_BUILD_ID_STORAGE_KEY, normalizedBuildId);
    } catch {}
    await clearBrowserCaches({ clearSessionStorage: true, clearStaleLocalKeys: true });
    performHardReload(normalizedBuildId);
    return true;
  }

  // First open on this browser or matching build ID: record current build ID & check server version.json
  try {
    window.localStorage.setItem(APP_BUILD_ID_STORAGE_KEY, normalizedBuildId);
  } catch {}

  // First-time visit: also purge any legacy SW caches before booting
  if (!storedBuildId) {
    void clearBrowserCaches({ clearSessionStorage: false, clearStaleLocalKeys: true });
  }

  // Non-blocking remote version check in case HTTP disk cache served an older index.html
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    void (async () => {
      try {
        const res = await fetch(`/version.json?_t=${Date.now()}`, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' },
        });
        if (!res.ok) return;
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) return;
        const data = (await res.json()) as { buildId?: string };
        const remoteBuildId = String(data?.buildId || '').trim();
        if (!remoteBuildId || remoteBuildId === normalizedBuildId) return;

        let remoteAlreadyTried = false;
        try {
          remoteAlreadyTried =
            window.sessionStorage.getItem(HARD_REFRESH_GUARD_KEY) === remoteBuildId;
        } catch {}
        if (remoteAlreadyTried) return;

        try {
          window.sessionStorage.setItem(HARD_REFRESH_GUARD_KEY, remoteBuildId);
          window.localStorage.setItem(APP_BUILD_ID_STORAGE_KEY, remoteBuildId);
        } catch {}
        await clearBrowserCaches({ clearSessionStorage: true, clearStaleLocalKeys: true });
        performHardReload(remoteBuildId);
      } catch {
        // Silently ignore offline/preview version check failures
      }
    })();
  }

  return false;
}
