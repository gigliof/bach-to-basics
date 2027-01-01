/**
 * Back up everything the app keeps on this device to one file, and restore
 * it, on this device or another (or the same app at another address: the
 * browser keeps each address's data apart).
 *
 * The file is JSON: the library (each song in full, with its MIDI, MusicXML,
 * the photo or PDF it was read from, finger edits and annotations, and the
 * takes you kept of it), the settings, the best Test scores, the best rounds of note reading and ear
 * training, the course's progress and the practice log. Binary data is base64.
 *
 * Restoring adds the songs (a song already here is replaced by the backup's
 * copy), replaces the settings and theme, keeps the better of two best
 * scores or rounds, and merges practice time without counting a day twice.
 */
import type { MusicDocument } from "@bach-to-basics/shared";
import type { Take } from "../utils/takes";
import { checkedProgress, COURSE_KEY, mergeProgress } from "../utils/course";
import { EAR_KEY } from "../utils/earTraining";
import { isBetterRound, READING_KEY } from "../utils/noteReading";
import { checkedBest, checkedDays, checkedEar, checkedReading, checkedSong } from "./backupCheck";
import {
  changeTakes,
  getLastSongId,
  listSongs,
  loadSong,
  loadTakes,
  mergeTakes,
  saveSong,
  setLastSongId,
  type SongEntry,
} from "./library";

export const BACKUP_APP = "bach-to-basics";
export const BACKUP_VERSION = 1;
const KEY_PREFIX = "b2b-";
const SETTINGS_KEY = "b2b-settings";
const THEME_KEY = "b2b-theme";
const BEST_KEY = "b2b-best-scores";
const LOG_KEY = "b2b-practice-log";
const DEVICE_KEY = "b2b-midi-device";

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  /** The app's own localStorage entries ("b2b-…"), as stored */
  storage: Record<string, string>;
  songs: { entry: SongEntry; doc: MusicDocument; takes?: Take[] }[];
  lastSongId: string | null;
  /** Songs of the file that can't be used, left out (absent: none) */
  damaged?: number;
}

// ── Binary data in JSON ───────────────────────────────────────────────────────

type Encoded = { __b64: string };

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  // In chunks: String.fromCharCode(...all) overflows the stack on big files
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromBase64(b64: string): ArrayBuffer {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}

/** A copy of `value` with every ArrayBuffer (or typed array) as { __b64 } */
export function encodeBinary(value: unknown): unknown {
  if (value instanceof ArrayBuffer) return { __b64: toBase64(value) } satisfies Encoded;
  if (ArrayBuffer.isView(value)) {
    const v = value;
    return {
      __b64: toBase64(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) as ArrayBuffer),
    };
  }
  if (Array.isArray(value)) return value.map(encodeBinary);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encodeBinary(v)]));
  }
  return value;
}

/** The reverse of encodeBinary: { __b64 } back to ArrayBuffers */
export function decodeBinary(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeBinary);
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (typeof o.__b64 === "string" && Object.keys(o).length === 1) return fromBase64(o.__b64);
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, decodeBinary(v)]));
  }
  return value;
}

// ── Merging what's already here ───────────────────────────────────────────────

type Best = Record<string, { score: number; tempoPct: number; date: string }>;

/** Everything from both, keeping the better of what's in each */
function mergeBests<T>(
  here: Record<string, T>,
  backup: Record<string, T>,
  isBetter: (a: T, b: T) => boolean
): Record<string, T> {
  const out = { ...here };
  for (const [k, v] of Object.entries(backup)) {
    const own = out[k];
    if (own === undefined || isBetter(v, own)) out[k] = v;
  }
  return out;
}

/** Best scores from both, keeping the higher score of each */
export const mergeBestScores = (here: Best, backup: Best): Best =>
  mergeBests(here, backup, (a, b) => a.score > b.score);

type Log = Record<string, Record<string, number>>;

/** Practice time from both: per day and song, the larger (restoring the same
 * backup twice, or onto the device it came from, counts nothing twice) */
export function mergePracticeLogs(here: Log, backup: Log): Log {
  const out: Log = {};
  for (const day of new Set([...Object.keys(here), ...Object.keys(backup)])) {
    const songs = { ...(here[day] ?? {}) };
    for (const [id, s] of Object.entries(backup[day] ?? {}))
      songs[id] = Math.max(songs[id] ?? 0, s);
    out[day] = songs;
  }
  return out;
}

const parse = <T>(raw: string | null | undefined, fallback: T): T => {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

// ── Back up / restore ─────────────────────────────────────────────────────────

/** Everything this device keeps, as a backup */
export async function makeBackup(now = new Date()): Promise<Backup> {
  const storage: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(KEY_PREFIX)) storage[key] = localStorage.getItem(key) ?? "";
  }
  const songs: Backup["songs"] = [];
  for (const entry of await listSongs()) {
    const doc = await loadSong(entry.id);
    const takes = await loadTakes(entry.id);
    if (doc) songs.push({ entry, doc, ...(takes.length > 0 && { takes }) });
  }
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    storage,
    songs,
    lastSongId: await getLastSongId(),
  };
}

export function backupToJson(backup: Backup): string {
  return JSON.stringify(encodeBinary(backup));
}

/** The backup in a file's text, or an error saying what's wrong with it */
export function backupFromJson(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file isn't a Bach to Basics backup.");
  }
  const b = data as Partial<Backup>;
  if (b?.app !== BACKUP_APP || typeof b.version !== "number" || !Array.isArray(b.songs)) {
    throw new Error("This file isn't a Bach to Basics backup.");
  }
  if (b.version > BACKUP_VERSION) {
    throw new Error("This backup is from a newer version of the app. Update the app first.");
  }
  const read = decodeBinary(b) as Backup;
  const songs = read.songs.map(checkedSong).filter((s) => s !== null);
  const damaged = read.songs.length - songs.length;
  return { ...read, songs, ...(damaged > 0 && { damaged }) };
}

/** Put a backup's contents on this device (the caller reloads the app after) */
export async function restoreBackup(backup: Backup): Promise<void> {
  const s = backup.storage ?? {};
  // Settings and theme: the backup's
  // (each setting is checked as they're loaded: persistence.ts)
  if (typeof s[SETTINGS_KEY] === "string") localStorage.setItem(SETTINGS_KEY, s[SETTINGS_KEY]);
  if (s[THEME_KEY] === "dark" || s[THEME_KEY] === "light")
    localStorage.setItem(THEME_KEY, s[THEME_KEY]);
  // The MIDI keyboard: only when this device has none chosen
  if (typeof s[DEVICE_KEY] === "string" && !localStorage.getItem(DEVICE_KEY))
    localStorage.setItem(DEVICE_KEY, s[DEVICE_KEY]);
  localStorage.setItem(
    BEST_KEY,
    JSON.stringify(
      mergeBestScores(
        parse(localStorage.getItem(BEST_KEY), {}),
        checkedBest(parse(s[BEST_KEY], {}))
      )
    )
  );
  const kept = (key: string) => parse<unknown>(localStorage.getItem(key), {});
  const saved = (key: string) => parse<unknown>(s[key], {});
  localStorage.setItem(
    READING_KEY,
    JSON.stringify(
      mergeBests(
        checkedReading(kept(READING_KEY)),
        checkedReading(saved(READING_KEY)),
        isBetterRound
      )
    )
  );
  localStorage.setItem(
    EAR_KEY,
    JSON.stringify(
      mergeBests(checkedEar(kept(EAR_KEY)), checkedEar(saved(EAR_KEY)), (a, b) => a > b)
    )
  );
  const hereLog = parse<{ days?: Log }>(localStorage.getItem(LOG_KEY), {}).days ?? {};
  const backupLog = checkedDays(parse<{ days?: Log }>(s[LOG_KEY], {})?.days ?? {});
  localStorage.setItem(
    LOG_KEY,
    JSON.stringify({ version: 1, days: mergePracticeLogs(hereLog, backupLog) })
  );
  const course = parse<object>(localStorage.getItem(COURSE_KEY), {});
  localStorage.setItem(
    COURSE_KEY,
    JSON.stringify({
      ...course, // where you are in it stays as it is here
      ...mergeProgress(checkedProgress(course), checkedProgress(parse(s[COURSE_KEY], {}))),
    })
  );
  for (const { entry, doc, takes } of backup.songs) {
    await saveSong(entry, doc);
    if (takes) await changeTakes(entry.id, (kept) => mergeTakes(kept, takes));
  }
  if (backup.songs.some((x) => x.entry.id === backup.lastSongId) && !(await getLastSongId()))
    await setLastSongId(backup.lastSongId);
}

/** "Bach to Basics backup 2026-12-07.json" */
export function backupFileName(now = new Date()): string {
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return `Bach to Basics backup ${d}.json`;
}
