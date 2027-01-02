import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import { VitePWA } from 'vite-plugin-pwa';
import removeConsole from 'vite-plugin-remove-console';
import checker from 'vite-plugin-checker';
import { seoPages } from './scripts/seo-pages';
import { TERRA_PAGES } from './src/lib/seo-pages';

const baseUrl = process.env.VITE_BASE_URL || '/';
const hostname = process.env.VITE_HOSTNAME || 'https://www.fung.es';

// Photo ID's addresses, one a language: identify|de/pilze-bestimmen|…
const photoId = Object.values(TERRA_PAGES.identify)
  .map(path => path.slice(1))
  .join('|');

// Cloudflare's Rocket Loader rewrites <script type="module"> into its own
// deferred loader, adding a round trip before any app code runs. data-cfasync
// opts out — and it has to be added here because Vite regenerates the entry
// script tag from scratch, dropping any attribute written in index.html.
const cfasyncOptOut = {
  name: 'cfasync-opt-out',
  transformIndexHtml: {
    order: 'post' as const,
    handler: (html: string) =>
      html.replace(
        /<script type="module"/g,
        '<script type="module" data-cfasync="false"'
      ),
  },
};

// https://vite.dev/config/
export default defineConfig({
  base: baseUrl,
  plugins: [
    cfasyncOptOut,
    // Please make sure that '@tanstack/router-plugin' is passed before '@vitejs/plugin-react'
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
    }),
    react(),
    VitePWA({
      // A new version installs in the background and waits instead of reloading
      // the page in use: for the next page change (routes/__root.tsx), or for
      // the app to be opened. Registered by src/lib/pwa.ts, which also hands
      // over to it.
      registerType: 'prompt',
      injectRegister: false,
      workbox: {
        // Huerta's morning alerts: show a push, open its garden on a tap.
        importScripts: ['huerta-push.js'],
        globPatterns: [
          '**/*.{js,css,html,ico,png,svg,webp,avif}',
          // The default map style and the dark one (dark mode's); the other
          // three are kept once a visitor picks them (runtimeCaching).
          'funges_style.json',
          'funges_style_dark.json',
          'offline-packages.json',
          'map-assets/**/*.{json,png,pbf}',
        ],
        // HEIC support is a fallback, so do not make every visitor download its
        // decoder chunk. Cache the JS + WASM after the first HEIC photo instead.
        // The landing shows one hero and one spectacle photo per season;
        // precaching the others would download them for nothing.
        globIgnores: [
          '**/heic-decoder-*.js',
          // Only readers in Australia and New Zealand load these names; kept
          // with their matrix on first use (runtimeCaching below).
          '**/bioclip-labels-anz-*.js',
          '**/landing/hero-*.webp',
          '**/landing/spectacle-*.webp',
          // Hundreds of season maps; a visitor opens a few of them. Only their
          // curves are kept, on first use (runtimeCaching below).
          '**/season-atlas/**',
          // "Since you were born": a visitor sees two or three of its photos.
          '**/lifetime/**',
          // Translations: a visitor needs one language, not six. Each file is
          // kept once loaded (runtimeCaching below, and src/lib/pwa.ts).
          '**/assets/locales/**',
          // Each species and crop page's own HTML, for search engines (the
          // root index.html, the app shell, stays for the offline fallback).
          '**/*/index.html',
          // Read by iOS when the app is added to the home screen, never
          // through the service worker.
          '**/splash-screens/**',
          // No page links it (the tab icon is icons/logo_1.png).
          'favicon.png',
          // Cooked at home, not in the forest: a recipe's photo is kept once
          // viewed (the image rule below), not downloaded by every visitor.
          '**/assets/recipes/**',
          // Huerta's crop photos and type icons: fetched by the garden page alone.
          '**/huerta/*/*.webp',
          // The game's pixel art: kept once played (game-art below).
          '**/assets/game/**',
        ],
        runtimeCaching: [
          // PMTiles use Range requests; SW can't cache 206 — NetworkOnly avoids ERR_CACHE_OPERATION_NOT_SUPPORTED. Keep first.
          {
            urlPattern: /\.pmtiles$/i,
            handler: 'NetworkOnly',
          },
          // The photo ID page, from the network: the edge adds COOP/COEP to
          // it alone, so the page is cross-origin isolated (and
          // multi-threaded). Offline, or with no answer in 4 s, it is the
          // precached shell with those headers added here. A kept network copy
          // failed on phones: the bar links to /identify, only the 301's target
          // /identify/ was kept, and a copy named scripts the next update
          // deleted. Excluded from navigateFallback for the same reason.
          {
            urlPattern: new RegExp(
              `^https?://[^/]+${baseUrl}(?:${photoId})(?:/(?:index\\.html)?)?(?:[?#].*)?$`
            ),
            // Serialised into the service worker: no imports, no closures.
            handler: async ({ request }) => {
              const network = fetch(request);
              const answer = await Promise.race([
                network,
                new Promise<void>(resolve => setTimeout(resolve, 4000)),
              ]).catch(() => undefined);
              if (answer) return answer;
              // ignoreSearch: precache keys end in ?__WB_REVISION__=…
              const shell: Response | undefined = await caches.match(
                'app.html',
                { ignoreSearch: true }
              );
              if (!shell) return network;
              const headers = new Headers(shell.headers);
              headers.set('Cross-Origin-Opener-Policy', 'same-origin');
              headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
              return new Response(shell.body, { headers });
            },
          },
          // onnxruntime-web runtime for photo identification. Emitted by Vite as
          // a content-hashed asset (~27MB), so it is deliberately NOT precached:
          // `.wasm` is absent from globPatterns above, and workbox's 2 MiB
          // precache ceiling would make the build THROW, not warn.
          //
          // A content hash in the filename means a new ORT version is a new URL,
          // so an effectively-permanent TTL cannot serve stale bytes.
          {
            urlPattern: /\/assets\/ort-wasm.*\.(?:wasm|mjs)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'ort-runtime-cache',
              expiration: {
                maxEntries: 6,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // One namespace of one language per file, content-hashed: a new
          // text is a new URL.
          {
            urlPattern: /\/assets\/locales\/.*\.js$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'locales-cache',
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/assets\/(?:heic-decoder|heic_dec).*\.(?:js|wasm)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'heic-decoder-cache',
              expiration: {
                maxEntries: 4,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // Precomputed BioCLIP text-embedding matrix (~1.6MB). Kept on runtime
          // caching rather than precache so adding `bin` to globPatterns cannot
          // later pull in some unrelated large binary and break the build.
          //
          // Matched under /assets/ because it is imported as a Vite asset and so
          // carries a content hash. That is what makes a year-long TTL safe: new
          // content is a new URL, so this cache cannot serve a matrix that
          // disagrees with the labels file it is index-aligned to.
          {
            urlPattern: /\/assets\/(?:.*\.bin|bioclip-labels-anz-.*\.js)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'bioclip-labels-cache',
              expiration: {
                maxEntries: 6,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // The bundled MatMulNBits probe (~40KB), used to decide which model
          // variant this device can run before committing to a ~280MB download.
          // It has to work offline, or an offline device could not open the
          // download gate at all.
          //
          // `[^/]+` is load-bearing: it matches /models/probe.onnx but NOT the R2
          // artifact at /models/bioclip/<version>/image_tower_int4.onnx. Without
          // it this rule would have the service worker cache a second 280MB copy
          // of a model that already lives in IndexedDB.
          {
            urlPattern: /\/models\/[^/]+\.onnx$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'bioclip-probe-cache',
              expiration: {
                maxEntries: 4,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // The map styles not precached: kept from the first time they load.
          {
            urlPattern: /\/funges_style[^/]*\.json$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'map-styles',
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // The game's art and sound, kept once played, in a cache of their
          // own so they do not push the recipe photos out of images-cache.
          // About 280 files for 21 places: room for them and one update's
          // worth of replaced ones, or a full run pushes the oldest out and
          // offline runs lose them.
          {
            urlPattern: /\/assets\/game\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'game-art',
              expiration: {
                maxEntries: 400,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
          // Static assets caching
          {
            urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp|avif|ico)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'images-cache',
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
              },
            },
          },
          // Fonts caching
          {
            urlPattern: /\.(?:woff|woff2|eot|ttf|otf)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'fonts-cache',
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
            },
          },
          // CSV data files - ensure downloads work when installed as PWA
          {
            urlPattern: /\/data\/.*\.csv$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'data-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24, // 1 day
              },
            },
          },
          // API calls - Network First with fallback
          {
            urlPattern: /^https:\/\/.*\/api\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cache',
              expiration: {
                maxEntries: 50,
                maxAgeSeconds: 60 * 60 * 24, // 1 day
              },
              networkTimeoutSeconds: 10,
            },
          },
          // Map style JSON — required to initialize the map. Cached on the
          // online visit so a downloaded region can still render the map offline.
          {
            urlPattern:
              /funges_style(_dark|_positron|_darkmatter|_topographic)?\.json$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              // Bump when style source URLs change so a newly deployed service
              // worker cannot serve JSON that still points at a retired host.
              cacheName: 'map-style-cache-v2',
              expiration: {
                maxEntries: 6,
                maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
              },
            },
          },
          // Legacy cross-origin fallback. Current styles use self-hosted glyphs
          // and sprites from public/map-assets, which are precached above.
          {
            urlPattern:
              /^https:\/\/protomaps\.github\.io\/basemaps-assets\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'map-fonts-cache',
              cacheableResponse: { statuses: [0, 200] },
              expiration: {
                maxEntries: 300,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
            },
          },
          // When each species is in season, place by place: the lists and My
          // spots say the same months offline once this has loaded.
          {
            urlPattern: /\/season-atlas\/curves\.json$/i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'season-curves' },
          },
          // Data JSON (e.g. scores_metadata.json for the "last updated" label).
          {
            urlPattern: /\/data\/.*\.json$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'data-json-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24, // 1 day
              },
            },
          },
        ],
        // Every page the worker opens: the app's shell. Not index.html, which
        // is the front page with its own text and photo (scripts/seo-pages.ts).
        navigateFallback: 'app.html',
        navigateFallbackAllowlist: [/^(?!\/__).*/],
        // /identify is the one page served cross-origin isolated (photo ID's
        // threads need it), and the headers live on the network response.
        // The precached app.html carries none, so serving it here would
        // quietly drop the page back to one thread — see the identify route
        // above, which adds them to the shell when it serves it offline.
        navigateFallbackDenylist: [
          /\/data\/.*\.csv$/,
          new RegExp(`^${baseUrl}(?:${photoId})(?:/|$)`),
        ],
        // No skipWaiting: a new version waits for its SKIP_WAITING message.
        // clientsClaim moves the page onto it as soon as it activates.
        clientsClaim: true,
        // Clean up old caches
        cleanupOutdatedCaches: true,
      },
      manifest: {
        name: 'Funges: foraging map and garden planner',
        short_name: 'Funges',
        description:
          'Foraging forecasts for wild mushrooms and plants, plus a planner for your vegetable garden. What grows around you and when.',
        theme_color: '#3d7e40',
        background_color: '#ffffff',
        display: 'standalone',
        scope: baseUrl,
        // Installed users open straight onto the map; the landing page at `/`
        // is for first visits from the web.
        start_url: `${baseUrl}map`,
        icons: [
          {
            src: `icons/logo_app.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            // opaque + padded: 'any maskable' on a transparent edge-to-edge logo
            // gets cropped into a bad adaptive launcher icon on Android
            src: `icons/logo_maskable.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: `icons/logo_1.png`,
            sizes: '256x256',
            type: 'image/png',
            purpose: 'any',
          },
        ],
        // Add categories for better app store discovery
        categories: ['nature', 'education', 'food', 'travel'],
        // Add screenshots for app stores
        screenshots: [
          {
            src: `icons/logo_app.png`,
            sizes: '512x512',
            type: 'image/png',
            form_factor: 'wide',
            label: 'Funges App Screenshot',
          },
        ],
        // Long-press on the app icon: one door into each space, the mark in
        // that space's fill colour (--happy-600). The Play app takes the same
        // two from twa-manifest.json, baked in at build time.
        shortcuts: [
          {
            name: 'Worth Foraging Now',
            short_name: 'Foraging now',
            description: 'The best nearby foraging targets right now',
            url: `worth-foraging-now`,
            icons: [{ src: `icons/shortcut_terra.png`, sizes: '192x192' }],
          },
          {
            name: 'My garden',
            short_name: 'My garden',
            description: 'Your garden plan and this week in it',
            url: `huerta/garden-planner`,
            icons: [{ src: `icons/shortcut_huerta.png`, sizes: '192x192' }],
          },
        ],
      },
    }),
    // The indexed pages' own HTML and sitemap.xml (every URL with its slash:
    // GitHub Pages serves folders, so /species 301s to /species/).
    seoPages({ origin: hostname }),
    removeConsole({
      includes: [
        'log',
        'debug',
        'warn',
        'trace',
        'dir',
        'group',
        'groupCollapsed',
        'groupEnd',
        'table',
        'time',
        'timeEnd',
        'timeLog',
        'count',
        'countReset',
        'assert',
        'clear',
      ],
    }),
    checker({
      typescript: true,
      eslint: false,
      stylelint: false,
    }),
  ],
  resolve: {
    alias: {
      '@': '/src',
      '@components': '/src/components',
      '@routes': '/src/routes',
      '@store': '/src/store',
      '@lib': '/src/lib',
      '@styles': '/src/styles',
      '@i18n': '/src/i18n',
      '@hooks': '/src/hooks',
      '@types': '/src/types',
    },
  },
  css: {
    preprocessorOptions: {
      scss: {
        // SCSS preprocessing options can be added here if needed
      },
    },
  },
  // The BioCLIP inference worker imports onnxruntime-web, which needs real ESM
  // (it dynamically imports its own WASM glue). Vite's default worker format is
  // 'iife', where `import` is a syntax error — so this must match the
  // `{ type: 'module' }` at the `new Worker(...)` call site in
  // src/lib/bioclip/session.ts.
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    // Both packages resolve sibling WASM files at runtime. Pre-bundling moves
    // their JS into `.vite/deps` without the WASM, making the request fall
    // through to index.html and fail compilation.
    exclude: ['onnxruntime-web', '@discourse/heic'],
  },
  server: {
    port: 3000,
    open: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    minify: 'esbuild',
    // es2015 had esbuild downlevel async/await and class fields into generator
    // + helper code: 22 KB raw / 6 KB gzip of the entry chunk, for browsers
    // that could not run this app's WASM or service worker anyway.
    target: 'es2020',
    // The game's art stays files, never inlined: inlined, it would ride in
    // the play chunk, which every visitor precaches.
    assetsInlineLimit: (file: string) =>
      /[\\/]assets[\\/]game[\\/]/.test(file) ? false : undefined,
    rollupOptions: {
      output: {
        // Recipe photos and the game's art in folders of their own, so the
        // precache can leave them out (globIgnores above).
        assetFileNames: asset =>
          asset.originalFileNames.some(name =>
            name.includes('src/assets/recipes/')
          )
            ? 'assets/recipes/[name]-[hash][extname]'
            : asset.originalFileNames.some(name =>
                  name.includes('src/assets/game/')
                )
              ? 'assets/game/[name]-[hash][extname]'
              : 'assets/[name]-[hash][extname]',
        // Translations in a folder of their own (assets/locales/de-species-…),
        // so the precache can leave them out.
        chunkFileNames: chunk => {
          const locale = chunk.facadeModuleId?.match(
            /[\\/]i18n[\\/]locales[\\/]([^\\/]+)[\\/]([^\\/]+)\.json$/
          );
          return locale
            ? `assets/locales/${locale[1]}-${locale[2]}-[hash].js`
            : 'assets/[name]-[hash].js';
        },
        manualChunks(id) {
          if (id.includes('node_modules/@discourse/heic')) {
            return 'heic-decoder';
          }
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: true,
  },
});
