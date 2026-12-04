import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {AuthSubscriptionProvider} from './context/AuthSubscriptionContext.tsx';
import './index.css';

function safeSessionGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSessionSet(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore restricted storage environments (private browsing / strict WebViews)
  }
}

// Automatic PWA Service Worker update & stale cache eviction on new GitHub Pages deployments
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    let hasReloadedForNewSw = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hasReloadedForNewSw) return;
      const key = 'adli_sw_controller_reload_v6';
      if (!safeSessionGet(key)) {
        hasReloadedForNewSw = true;
        safeSessionSet(key, '1');
        window.location.reload();
      }
    });

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        void updateSW(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          registration.update().catch(() => {});
          window.setInterval(() => {
            registration.update().catch(() => {});
          }, 30 * 60 * 1000);
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              registration.update().catch(() => {});
            }
          });
        }
      },
      onRegisterError(err) {
        console.warn('[PWA Register Warning]', err);
      },
    });

    // Guard against stale chunk preloads across deployments
    window.addEventListener('vite:preloadError', (event) => {
      event.preventDefault();
      const key = 'adli_preload_reload_once_v6';
      if (!safeSessionGet(key)) {
        safeSessionSet(key, '1');
        window.location.reload();
      }
    });
  } catch (swInitErr) {
    console.warn('[PWA Init Warning]', swInitErr);
  }
}

const rootElement = document.getElementById('root');
if (rootElement) {
  try {
    createRoot(rootElement).render(
      <ErrorBoundary>
        <AuthSubscriptionProvider>
          <App />
        </AuthSubscriptionProvider>
      </ErrorBoundary>
    );
    (window as unknown as { __adliAppMounted?: boolean }).__adliAppMounted = true;
  } catch (mountErr) {
    console.error('[App Mount Error]', mountErr);
    const showBootError = (window as unknown as { __adliShowBootError?: (msg: string) => void })
      .__adliShowBootError;
    if (typeof showBootError === 'function') {
      showBootError(mountErr instanceof Error ? mountErr.message : String(mountErr));
    }
  }
}
