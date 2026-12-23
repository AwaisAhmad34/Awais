import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  memoryLocalCache,
  memoryLruGarbageCollector,
  setLogLevel,
  Firestore,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

// Silence noisy internal Firestore WebChannel connection retry logs in iframe/proxy environments
try {
  setLogLevel('error');
} catch {}

// Preserve existing offline data. Cache repair must be explicit and backed up.

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

let firestoreDb: Firestore;
export let indexedDbPersistenceStatus: 'active' | 'fallback' | 'memory' = 'memory';

const isBrowser = typeof window !== 'undefined';

try {
  // Use memoryLocalCache with LRU garbage collector to prevent IndexedDB cursor corruption.
  // In browsers, force long-polling with a 15s timeout so proxied preview iframes and corporate
  // firewalls avoid buffering-proxy resets on initial WebChannel streams. Keep guarded because
  // experimentalForceLongPolling is unsupported in Node.js environments.
  firestoreDb = initializeFirestore(
    app,
    {
      ...(isBrowser
        ? {
            experimentalForceLongPolling: true,
            experimentalLongPollingOptions: { timeoutSeconds: 15 },
          }
        : {}),
      ignoreUndefinedProperties: true,
      localCache: memoryLocalCache({
        garbageCollector: memoryLruGarbageCollector(),
      }),
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  firestoreDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = firestoreDb;

let firebaseAuth: Auth;
try {
  // Strictly use in-memory persistence so refreshing the screen never auto-authenticates a cached session
  firebaseAuth = initializeAuth(app, {
    persistence: inMemoryPersistence,
  });
} catch {
  firebaseAuth = getAuth(app);
  setPersistence(firebaseAuth, inMemoryPersistence).catch(() => {});
}

export const auth = firebaseAuth;

async function warmFirestoreRestConnection(timeoutMs = 5000): Promise<boolean> {
  if (typeof fetch !== 'function') return true;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const url =
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}` +
      `/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}` +
      `/documents/system_state/platform_owner_registry?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    return res.status < 500;
  } catch {
    return false;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

// Skill Directive: Test Firestore connectivity on boot with online check, REST TLS warmup, and single transient retry
async function testConnection(attempt = 1): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  const reachable = await warmFirestoreRestConnection(5000);
  if (!reachable) {
    if (attempt === 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return testConnection(2);
    }
    return;
  }
  try {
    await getDocFromServer(doc(db, 'system_state', 'connection_test'));
  } catch (error: any) {
    const code = String(error?.code || '').toLowerCase();
    const msg = error instanceof Error ? error.message : String(error || '');
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return;
    }
    if ((code === 'unavailable' || msg.includes('unavailable')) && attempt === 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return testConnection(2);
    }
  }
}

if (isBrowser) {
  let bootCheckTimer: ReturnType<typeof setTimeout> | null = null;
  const runCheck = () => {
    if (bootCheckTimer !== null) clearTimeout(bootCheckTimer);
    // Slight delay lets startup cache-bust hard reload checks finish before opening a watch stream
    bootCheckTimer = setTimeout(() => {
      bootCheckTimer = null;
      void testConnection(1);
    }, 800);
  };
  if (document.readyState === 'complete') {
    runCheck();
  } else {
    window.addEventListener('load', runCheck, { once: true });
  }
  window.addEventListener('online', () => {
    void testConnection(1);
  });
}
