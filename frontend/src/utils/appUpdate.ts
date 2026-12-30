/**
 * New versions of the app. The service worker keeps the app's files for use
 * without a network, and downloads a new version while the one open goes on. The
 * files open stay until the page is refreshed: a part of the app only loaded when
 * it's used (the PDF export, say) would otherwise be missing by then.
 */
import { create } from "zustand";
import { appFile } from "./site";

interface AppUpdate {
  /** A new version is here, and a refresh opens it */
  ready: boolean;
  dismiss: () => void;
}

export const useAppUpdate = create<AppUpdate>((set) => ({
  ready: false,
  dismiss: () => set({ ready: false }),
}));

const HOUR = 3_600_000;
let registration: ServiceWorkerRegistration | null = null;

export async function watchForUpdates() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const workers = navigator.serviceWorker;
  const offer = () => useAppUpdate.setState({ ready: true });
  // Another tab was refreshed: the files of this one are gone
  // (on a first visit, it's only the first version taking its place)
  let hadOne = !!workers.controller;
  workers.addEventListener("controllerchange", () => {
    if (hadOne) offer();
    hadOne = true;
  });
  // Tells the next version that this page asks for it (public/update-worker.js)
  await caches.open("asks-to-update");

  const reg = await workers.register(appFile("sw.js"), { scope: import.meta.env.BASE_URL });
  registration = reg;
  if (reg.waiting && workers.controller) offer();
  const follow = (worker: ServiceWorker | null) =>
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed" && workers.controller && reg.waiting) offer();
    });
  follow(reg.installing);
  reg.addEventListener("updatefound", () => follow(reg.installing));

  // The browser looks when the app is opened. Left open for days, it looks on coming back
  let looked = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || Date.now() - looked < HOUR) return;
    looked = Date.now();
    reg.update().catch(() => {}); // no network
  });
}

/** Open the new version */
export function refreshToUpdate() {
  const waiting = registration?.waiting;
  if (!waiting) return location.reload();
  navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), {
    once: true,
  });
  waiting.postMessage({ type: "SKIP_WAITING" });
}
