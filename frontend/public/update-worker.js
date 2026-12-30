// Part of the service worker (vite.config.ts, workbox.importScripts).
// A new version waits until the page asks for it (src/utils/appUpdate.ts). The
// pages of versions before that never ask, so for them it takes over by itself.
self.addEventListener("install", (e) => {
  e.waitUntil(caches.has("asks-to-update").then((asks) => asks || self.skipWaiting()));
});
