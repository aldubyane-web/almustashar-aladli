import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

function sanitizeBuildApiKey(raw: string | undefined): string {
  if (!raw) return '';
  const exact = raw.match(/(?:AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z_.-]{20,})/);
  if (exact) return exact[0];
  const firstLine =
    raw
      .replace(/\r/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[`'"]/g, '').trim())
      .find((line) => line.length > 0 && !line.startsWith('```')) || '';
  return !/\s/.test(firstLine) ? firstLine : '';
}

export default defineConfig(({command, mode}) => {
  const env = loadEnv(mode, '.', '');
  const geminiApiKey = sanitizeBuildApiKey(
    env.GEMINI_API_KEY ||
      env.VITE_GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      process.env.VITE_GEMINI_API_KEY ||
      ''
  );

  return {
    base: command === 'build' ? './' : '/',
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(geminiApiKey),
      __APP_GEMINI_API_KEY__: JSON.stringify(geminiApiKey),
    },
    build: {
      chunkSizeWarningLimit: 6000,
      rolldownOptions: {
        output: {
          codeSplitting: false,
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'adli-dev-static-and-ws-guard',
        apply: 'serve',
        enforce: 'post',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.url === '/privacy' || req.url === '/privacy/') {
              const privacyFile = path.resolve(import.meta.dirname, 'public', 'privacy.html');
              if (fs.existsSync(privacyFile)) {
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.end(fs.readFileSync(privacyFile, 'utf-8'));
                return;
              }
            }
            next();
          });
        },
        transform(code, id) {
          if (
            process.env.DISABLE_HMR === 'true' &&
            (id.includes('/vite/dist/client/client.mjs') || id.endsWith('@vite/client'))
          ) {
            const patched = code.replace(
              /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
              'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });'
            );
            return { code: patched, map: null };
          }
          return null;
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        manifest: false,
        includeAssets: ['manifest.json'],
        workbox: {
          cacheId: 'almustashar-aladli-v6',
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{ico,png,svg,woff,woff2}'],
          globIgnores: ['**/assets/aistudio/**'],
          navigateFallback: null,
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: ({ request }) => request.mode === 'navigate',
              handler: 'NetworkFirst',
              options: {
                cacheName: 'adli-html-pages-v6',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: ({ url }) =>
                url.origin === self.location.origin && /\.(?:js|css)$/i.test(url.pathname),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'adli-app-assets-v6',
                networkTimeoutSeconds: 6,
                expiration: {
                  maxEntries: 30,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

