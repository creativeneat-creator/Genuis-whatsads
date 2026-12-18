import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  let hmrOrWsDisabled = process.env.DISABLE_HMR === 'true';
  return {
    plugins: [
      {
        name: 'safe-vite-client-when-hmr-disabled',
        apply: 'serve',
        enforce: 'post',
        configResolved(resolved) {
          if (resolved.server.hmr === false || resolved.server.ws === false) {
            hmrOrWsDisabled = true;
          }
        },
        transform(code: string, id: string) {
          if (!hmrOrWsDisabled) return null;
          if (!id.includes('vite/dist/client/client.mjs') && !id.includes('@vite/client')) {
            return null;
          }
          let patched = code.replace(
            'ws.send(JSON.stringify(data));',
            'if (!ws || ws.readyState !== 1) return;\n\t\t\tws.send(JSON.stringify(data));'
          );
          if (patched.includes('await wsTransport.connect(handlers);')) {
            patched = patched.replace(
              'async connect(handlers) {',
              'async connect(_handlers) {\n\t\t\treturn;'
            );
          }
          return patched !== code ? { code: patched, map: null } : null;
        },
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'script-defer',
        includeAssets: ['apple-touch-icon.png', 'icon.svg', 'push-sw.js', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'WhatsAds — Régie Publicitaire Multi-Canaux',
          short_name: 'WhatsAds',
          description: 'Plateforme publicitaire WhatsApp Status, TikTok, YouTube, Telegram, Facebook & Instagram avec suivi anti-fraude.',
          lang: 'fr',
          categories: ['business', 'marketing', 'social'],
          theme_color: '#059669',
          background_color: '#ffffff',
          display: 'standalone',
          orientation: 'portrait-primary',
          scope: '/',
          start_url: '/',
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
          shortcuts: [
            {
              name: 'Lancer une campagne',
              short_name: 'Annonceur',
              description: 'Créer et diffuser une campagne WhatsApp, TikTok ou YouTube',
              url: '/?mode=register&role=advertiser',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Monétiser mon audience',
              short_name: 'Créateur',
              description: 'Accéder aux missions rémunérées et suivre mes gains',
              url: '/?mode=register&role=publisher',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
        },
        workbox: {
          importScripts: ['/push-sw.js'],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff,woff2,json}'],
          globIgnores: ['**/assets/aistudio/image_*.png', '**/src/assets/images/*.webp', '**/*.txt', '**/*.pdf', '**/*.map'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/studio-ai-models\//,
            /^\/t\//,
            /^\/i\//,
            /^\/c\//,
            /^\/sitemap\.xml$/,
            /^\/robots\.txt$/,
          ],
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'whatsads-google-fonts-stylesheets',
                expiration: {
                  maxEntries: 15,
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
                cacheName: 'whatsads-google-fonts-webfonts',
                expiration: {
                  maxEntries: 30,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({ request, url }) =>
                request.destination === 'image' ||
                url.pathname.startsWith('/assets/') ||
                url.pathname.startsWith('/src/assets/'),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'whatsads-images-media-cache',
                expiration: {
                  maxEntries: 160,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({ url, request }) =>
                request.method === 'GET' &&
                (url.pathname === '/api/v1/countries' ||
                  url.pathname === '/api/v1/targeting/catalog'),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'whatsads-static-catalog-cache',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/v1/public/map-tiles/'),
              handler: 'NetworkOnly',
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
          navigateFallback: 'index.html',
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
          const rootDir = import.meta.dirname || process.cwd();
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'lucide-react'],
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/scheduler/')
            ) {
              return 'react-vendor';
            }
            if (id.includes('/node_modules/lucide-react/')) {
              return 'ui-icons';
            }
            if (id.includes('/node_modules/leaflet/')) {
              return 'geo-maps';
            }
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
