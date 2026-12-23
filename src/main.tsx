import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import {
  clearBrowserCaches,
  clearCacheAndHardReload,
  performHardReload,
  runStartupCacheBustAndHardRefresh,
} from './utils/cacheRefresh';

const BUILD_ID = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : 'dev';

window.__APLUS_CLEAR_CACHE_AND_RELOAD__ = () => clearCacheAndHardReload(BUILD_ID);

async function bootstrap() {
  // Automatically clear stale caches from previous browser visits and hard-refresh once on new builds
  const reloading = await runStartupCacheBustAndHardRefresh(BUILD_ID);
  if (reloading) return;

  // Register Service Worker with immediate update + automatic cache cleanup on new releases
  try {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        void (async () => {
          await clearBrowserCaches({ clearSessionStorage: false, clearStaleLocalKeys: true });
          try {
            await updateSW(true);
          } catch {}
          performHardReload(BUILD_ID);
        })();
      },
      onRegisteredSW(swUrl, reg) {
        window.__APLUS_SW_READY__ = Boolean(swUrl);
        if (reg) {
          void reg.update().catch(() => {});
        }
      },
      onOfflineReady() {
        window.__APLUS_SW_READY__ = true;
      },
      onRegisterError() {
        // Ignore SW registration warnings in dev preview
      },
    });
  } catch {
    // Ignore SW errors in restricted iframe environments
  }

  createRoot(document.getElementById('root')!).render(<App />);
}

void bootstrap();
