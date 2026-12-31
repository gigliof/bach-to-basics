/**
 * Remembers the user's settings between visits, and clears everything on request.
 *
 * - Settings: localStorage (small, read synchronously at startup so the first
 *   paint already uses them).
 * - Songs: IndexedDB (each can be several MB: MIDI bytes + MusicXML + notes),
 *   managed by library.ts.
 *
 * Everything here is best-effort: private mode, full storage or a blocked
 * database just means nothing is remembered - never an error for the user.
 */
import type { MusicDocument } from "@bach-to-basics/shared";
import { isUsable, isUsableField } from "./settingsLimits";
import type { AppSettings } from "./useAppStore";

const SETTINGS_KEY = "b2b-settings";
/** Every localStorage key the app owns starts with this */
const KEY_PREFIX = "b2b-";

/** Set by clearAllData: a save still pending must not write anything back. */
let cleared = false;
const SETTINGS_VERSION = 1;

/** Not stored in the settings blob: theme has its own key (it keeps following
 * the OS preference until the user picks one). */
const NOT_PERSISTED = new Set<keyof AppSettings>(["theme"]);

/** Settings -> JSON-safe object (Sets become arrays). */
export function serializeSettings(settings: AppSettings): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (NOT_PERSISTED.has(key as keyof AppSettings)) continue;
    out[key] = value instanceof Set ? [...value] : value;
  }
  return out;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Merge stored values over the defaults, keeping only keys the app knows and
 * values the app can work with. Anything else (renamed settings, hand-edited
 * storage, older versions, a damaged backup) silently falls back to the default.
 */
export function mergeStoredSettings(stored: unknown, defaults: AppSettings): AppSettings {
  const merged = { ...defaults } as Record<string, unknown>;
  if (!isPlainObject(stored)) return defaults;
  for (const [key, def] of Object.entries(defaults)) {
    if (NOT_PERSISTED.has(key as keyof AppSettings) || !(key in stored)) continue;
    const value = stored[key];
    if (def instanceof Set) {
      // (The hands that play)
      if (Array.isArray(value) && value.length && value.every((v) => v === "left" || v === "right"))
        merged[key] = new Set(value);
    } else if (isPlainObject(def)) {
      // Nested settings (colors, hand volume, speed trainer): merge field by field
      if (isPlainObject(value)) {
        const nested = { ...def };
        for (const [k, d] of Object.entries(def))
          if (typeof value[k] === typeof d && isUsableField(k, value[k])) nested[k] = value[k];
        merged[key] = nested;
      }
    } else if (typeof value === typeof def && isUsable(key, value)) {
      merged[key] = value;
    }
  }
  return merged as unknown as AppSettings;
}

export function loadSettings(defaults: AppSettings): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed) || parsed.version !== SETTINGS_VERSION) return defaults;
    return mergeStoredSettings(parsed.settings, defaults);
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: AppSettings): void {
  if (cleared) return;
  try {
    window.localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ version: SETTINGS_VERSION, settings: serializeSettings(settings) })
    );
  } catch {
    /* storage unavailable or full - ignore */
  }
}

// ── Songs (IndexedDB) ─────────────────────────────────────────────────────────
// The song library lives in IndexedDB; see library.ts.

export const DB_NAME = "bach-to-basics";

/** A song worth keeping: fully imported (has notes to play). */
export function isRestorable(doc: MusicDocument | null): doc is MusicDocument {
  return !!doc && Array.isArray(doc.notes) && doc.notes.length > 0;
}

// ── Clear everything ──────────────────────────────────────────────────────────

/** Where the app lives. Other projects can share its site, as on the public link. */
const appScope = () => new URL(import.meta.env.BASE_URL, window.location.origin).href;
/** The caches named in vite.config.ts and utils/appUpdate.ts, and the offline copy of the app */
const isOwnCache = (name: string) =>
  ["listening", "smplr-samples", "asks-to-update"].includes(name) || name.endsWith(appScope());

/**
 * Forget everything the app keeps on this device: settings, theme, the song
 * library (with finger edits and annotations), best scores and the last MIDI
 * device. Also
 * drops the offline copy of the app, so the next load fetches the newest
 * version. The caller reloads the page afterwards.
 */
export async function clearAllData(): Promise<void> {
  cleared = true;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    /* storage unavailable - nothing to clear */
  }
  await Promise.allSettled([
    new Promise<void>((resolve) => {
      if (typeof indexedDB === "undefined") return resolve();
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    }),
    (async () => {
      if (typeof caches === "undefined") return;
      for (const key of await caches.keys()) if (isOwnCache(key)) await caches.delete(key);
    })(),
    (async () => {
      if (!("serviceWorker" in navigator)) return;
      for (const reg of await navigator.serviceWorker.getRegistrations())
        if (reg.scope === appScope()) await reg.unregister();
    })(),
  ]);
}
