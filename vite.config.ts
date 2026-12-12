import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const PWA_MANIFEST = {
  id: '/',
  name: 'AURIX — Music Without Limits',
  short_name: 'AURIX',
  description:
    'Minimalist monochrome music streaming, synchronized Jam Rooms, timestamped lyrics, and AI discovery.',
  theme_color: '#080808',
  background_color: '#080808',
  display: 'standalone' as const,
  start_url: '/',
  scope: '/',
  handle_links: 'preferred' as const,
  launch_handler: {
    client_mode: 'navigate-existing' as const,
  },
  icons: [
    {
      src: '/pwa-192x192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/pwa-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/pwa-maskable-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
};

const NOOP_DEV_SW_VIRTUAL_ID = '\0aurix-noop-dev-sw';

export default defineConfig(() => {
  return {
    plugins: [
      {
        name: 'aurix-pwa-dev-safe',
        apply: 'serve',
        enforce: 'pre',
        resolveId(id: string) {
          if (id === '/@vite-plugin-pwa/pwa-entry-point-loaded' || id.endsWith('pwa-entry-point-loaded')) {
            return NOOP_DEV_SW_VIRTUAL_ID;
          }
          return undefined;
        },
        load(id: string) {
          if (id === NOOP_DEV_SW_VIRTUAL_ID) {
            return 'export default function registerDevSW() {}\n';
          }
          return undefined;
        },
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const urlPath = (req.url || '').split('?')[0];
            if (urlPath === '/@vite-plugin-pwa/pwa-entry-point-loaded') {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end('export default function registerDevSW() {}\n');
              return;
            }
            if (urlPath === '/dev-sw.js') {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end(
                `self.addEventListener('install', () => self.skipWaiting());\n` +
                  `self.addEventListener('activate', (event) => {\n` +
                  `  event.waitUntil((async () => {\n` +
                  `    const keys = await caches.keys();\n` +
                  `    await Promise.all(keys.map((k) => caches.delete(k)));\n` +
                  `    await self.registration.unregister();\n` +
                  `    const clients = await self.clients.matchAll({ type: 'window' });\n` +
                  `    clients.forEach((c) => c.navigate(c.url));\n` +
                  `  })());\n` +
                  `});\n`
              );
              return;
            }
            if (urlPath === '/manifest.webmanifest') {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-cache');
              res.end(JSON.stringify(PWA_MANIFEST, null, 2));
              return;
            }
            next();
          });
        },
        transformIndexHtml: {
          order: 'post',
          handler(html: string) {
            let out = html.replace(
              /<script[^>]*id="vite-plugin-pwa:register-dev-sw"[^>]*>[\s\S]*?<\/script>\s*/gi,
              ''
            );
            if (!/rel=["']manifest["']/i.test(out)) {
              out = out.replace(
                '</head>',
                '    <link rel="manifest" href="/manifest.webmanifest" />\n  </head>'
              );
            }
            return out;
          },
        },
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: PWA_MANIFEST,
        workbox: {
          importScripts: ['/sw-push.js'],
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,jpg}'],
          navigateFallbackDenylist: [
            /^\/api(\/|$)/,
            /^\/s(\/|$)/,
            /^\/j(\/|$)/,
            /^\/p(\/|$)/,
            /^\/ws(\/|$)/,
            /^\/audio\//,
          ],
          runtimeCaching: [
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith('/s/') ||
                url.pathname === '/s' ||
                url.pathname.startsWith('/j/') ||
                url.pathname.startsWith('/p/'),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith('/api/') || url.pathname === '/api',
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith('/ws/') || url.pathname === '/ws',
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'aurix-google-fonts',
                expiration: { maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'aurix-gstatic-fonts',
                expiration: { maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /\/audio\/.+\.(mp3|wav)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'aurix-offline-audio',
                expiration: { maxEntries: 24, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      sourcemap: false,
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
