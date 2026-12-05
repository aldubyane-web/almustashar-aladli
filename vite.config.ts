import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(({command}) => {
  return {
    base: command === 'build' ? './' : '/',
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
            const staticPageMap: Record<string, string> = {
              '/privacy': 'privacy.html',
              '/privacy/': 'privacy.html',
              '/about': 'about.html',
              '/about/': 'about.html',
              '/faq': 'faq.html',
              '/faq/': 'faq.html',
            };
            const matchedFile = req.url ? staticPageMap[req.url] : undefined;
            if (matchedFile) {
              const targetFile = path.resolve(import.meta.dirname, 'public', matchedFile);
              if (fs.existsSync(targetFile)) {
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.end(fs.readFileSync(targetFile, 'utf-8'));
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
          cacheId: 'almustashar-aladli-v13',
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
                cacheName: 'adli-html-pages-v13',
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
                cacheName: 'adli-app-assets-v13',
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

