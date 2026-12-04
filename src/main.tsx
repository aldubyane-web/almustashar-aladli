import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {AuthSubscriptionProvider} from './context/AuthSubscriptionContext.tsx';
import './index.css';

// Automatic PWA Service Worker update & stale cache eviction on new GitHub Pages deployments
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let hasReloadedForNewSw = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hasReloadedForNewSw) return;
    const key = 'adli_sw_controller_reload_v5';
    if (!window.sessionStorage.getItem(key)) {
      hasReloadedForNewSw = true;
      window.sessionStorage.setItem(key, '1');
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
        // Check immediately on load and whenever tab becomes visible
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
  });

  // Guard against stale chunk preloads across deployments
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    const key = 'adli_preload_reload_once';
    if (!window.sessionStorage.getItem(key)) {
      window.sessionStorage.setItem(key, '1');
      window.location.reload();
    }
  });
}

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <ErrorBoundary>
      <AuthSubscriptionProvider>
        <App />
      </AuthSubscriptionProvider>
    </ErrorBoundary>
  );
}
