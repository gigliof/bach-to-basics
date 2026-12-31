import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { alphaTab } from "@coderline/alphatab-vite";
import { resolve } from "path";

/** React's hot reload writes a script into the page, which the policy in index.html refuses */
const allowHotReload = (): Plugin => ({
  name: "allow-hot-reload",
  apply: "serve",
  transformIndexHtml: (html) =>
    html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"),
});

export default defineConfig({
  plugins: [
    // Copies alphaTab's notation font (Bravura) into the build at /font/ and wires
    // its worker. Without it, production builds request a font that doesn't exist,
    // the SPA fallback serves index.html instead, and the sheet renders blank.
    alphaTab(),
    react(),
    allowHotReload(),
    tailwindcss(),
    VitePWA({
      // A new version is downloaded in the background and waits until the page is
      // refreshed: the app registers it and says so itself (src/utils/appUpdate.ts).
      registerType: "prompt",
      injectRegister: false,

      // Off in dev so HMR isn't interfered with by cached responses.
      devOptions: { enabled: false },

      // App icons + display name shown on install / home-screen / dock.
      manifest: {
        name: "Bach to Basics",
        short_name: "Bach to Basics",
        description:
          "Browser-based piano practice tool - falling notes, sheet music, MIDI, and practice tools",
        theme_color: "#8360cc", // matches the purple accent
        background_color: "#0a0a0a",
        display: "standalone",
        orientation: "landscape-primary",
        // (it starts, and stays, in the folder the app is built for)
        icons: [
          // The logo on a white square; the maskable one leaves room for the
          // device to cut it into a circle
          {
            src: "icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "apple-touch-icon.png",
            sizes: "180x180",
            type: "image/png",
          },
          {
            src: "favicon.png",
            sizes: "32x32",
            type: "image/png",
          },
        ],
      },

      workbox: {
        // The first visit works offline without a refresh
        clientsClaim: true,
        importScripts: ["update-worker.js"],

        // Precache built static assets so the shell loads instantly + works offline.
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2,musicxml,mxl,glb}", "**/mp3-*.wasm"],

        // Don't try to precache the soundfont folder (large; fetched lazily by AlphaTab).
        // Bravura.svg is a legacy font format browsers never load (they use .woff2);
        // matching the "svg" glob above would add 1.8 MB to the offline cache.
        // What listens to recordings is large, and kept once it has been used (below).
        globIgnores: [
          "update-worker.js",
          "**/soundfont/**",
          "**/font/Bravura.svg",
          "**/basic-pitch/**",
          "**/hearNotes.worker-*.js",
        ],

        // Critical: NEVER cache backend API calls - we want fresh data, not a stale
        // cached response (e.g. old fingerings, old transcription results).
        navigateFallbackDenylist: [/^\/api/],

        // Runtime caching for cross-origin sample CDNs (smplr): serve fresh when online,
        // fall back to cache when offline so the on-screen piano still works.
        // Hosts: gleitz (Soundfont), smpldsnds (SplendidGrandPiano + ElectricPiano).
        runtimeCaching: [
          // Listening to recordings: the model, and what runs it
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin &&
              /\/(basic-pitch\/|assets\/(hearNotes\.worker|tfjs-backend-wasm))/.test(url.pathname),
            handler: "CacheFirst",
            options: { cacheName: "listening", expiration: { maxEntries: 10 } },
          },
          {
            urlPattern: /^https:\/\/(smpldsnds|gleitz)\.github\.io\//,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "smplr-samples",
              expiration: { maxEntries: 500, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],

        // Bigger than the default 2 MiB so AlphaTab's bundle isn't rejected from precache.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  resolve: {
    alias: {
      "@bach-to-basics/shared": resolve(__dirname, "../shared/types/index.ts"),
    },
  },
  server: {
    port: 5173,
    // With --host anyone on the network can ask for the project's files: not for
    // these (the first ones are Vite's own list)
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.claude/**"] },
    proxy: {
      "/api": {
        target: "http://localhost:8000",
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["@coderline/alphatab"],
    include: [
      "pixi.js",
      // Only the worker that listens to recordings asks for these: found late, they'd
      // reload the page in the middle of it
      "@tensorflow/tfjs-core",
      "@tensorflow/tfjs-converter",
      "@tensorflow/tfjs-backend-webgl",
      "@tensorflow/tfjs-backend-wasm",
      // Likewise the one that writes MP3 files
      "wasm-media-encoders",
    ],
  },
});
