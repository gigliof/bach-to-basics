/**
 * The song library: every piece imported on this device, kept in IndexedDB.
 *
 * Three object stores:
 *  - "library": one small SongEntry per song (what a card shows, plus the
 *    song's practice settings), so the library opens fast however many songs
 *    there are.
 *  - "songs": the full MusicDocument (MIDI, MusicXML, notes, fingering edits,
 *    annotations), read only when a song is opened.
 *  - "takes": what you played along with each song and kept (utils/takes.ts).
 * The "session" store keeps the id of the song that was open last.
 *
 * Everything is best-effort, like the rest of persistence: private mode, full
 * storage or a blocked database means nothing is kept, never an error.
 */
import type { KeySignature, MusicDocument, SourceType } from "@bach-to-basics/shared";
import { songFingerprint } from "../utils/bestScores";
import { isExerciseId } from "../utils/exerciseId";
import { originalOf } from "../utils/versions";
import type { Take } from "../utils/takes";
import type { SongVideo } from "../utils/videoSync";
import { DB_NAME, isRestorable } from "./persistence";

const DB_VERSION = 3;
const SESSION_STORE = "session";
const SONGS_STORE = "songs";
const LIBRARY_STORE = "library";
const TAKES_STORE = "takes";
const LAST_SONG_KEY = "lastSongId";
/** Version 1 kept only the last song, under this key of the session store */
const V1_LAST_DOCUMENT_KEY = "lastDocument";

/** The practice settings each song remembers (display settings stay global) */
export interface SongPractice {
  transposeSemitones: number;
  tempoMultiplier: number;
  loopStart: number | null;
  loopEnd: number | null;
  /** A YouTube video to play along with */
  video?: SongVideo | null;
}

export const DEFAULT_PRACTICE: SongPractice = {
  transposeSemitones: 0,
  tempoMultiplier: 1,
  loopStart: null,
  loopEnd: null,
  video: null,
};

export interface SongEntry {
  /** Same as the document's id */
  id: string;
  /** songFingerprint of the notes: the same piece imported again matches it */
  fingerprint: string;
  title: string;
  composer: string | null;
  keySignature: KeySignature | null;
  totalDuration: number;
  sourceType: SourceType;
  /** ISO dates */
  addedAt: string;
  openedAt: string;
  playedAt: string | null;
  favorite: boolean;
  practice: SongPractice;
  /** The first system of the sheet music, as SVG markup; null: there's no
   * sheet music to draw it from; absent: not made yet */
  thumbnail?: string | null;
  /** Estimated difficulty, 1 (beginner) to 5 (advanced); absent: not yet */
  level?: number;
}

// ── Pure helpers (tested) ─────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
};

/** The composer named in a MusicXML score (<creator type="composer">), if any */
export function composerFromMusicXml(xml: string | null | undefined): string | null {
  if (!xml) return null;
  const m = /<creator[^>]*type\s*=\s*["']composer["'][^>]*>([^<]*)<\/creator>/i.exec(xml);
  const name = m?.[1]!
    .replace(/&(amp|lt|gt|quot|apos);/g, (e) => ENTITIES[e] ?? e)
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
  return name || null;
}

/**
 * The library entry for a document: a new one, or `existing` brought up to
 * date (the card data can change as the sheet music or the notes arrive).
 * The title, favourite, dates and practice settings of an existing entry are
 * kept.
 */
export function entryFromDocument(
  doc: MusicDocument,
  existing: SongEntry | null,
  practice: SongPractice,
  now: Date = new Date()
): SongEntry {
  const iso = now.toISOString();
  // The card is of the piece as written, whichever version is open
  doc = originalOf(doc);
  return {
    id: doc.id,
    fingerprint: songFingerprint(doc.notes),
    title: existing?.title ?? doc.title,
    composer: composerFromMusicXml(doc.musicXml) ?? existing?.composer ?? null,
    keySignature: doc.keySignature,
    totalDuration: doc.totalDuration,
    sourceType: doc.sourceType,
    addedAt: existing?.addedAt ?? iso,
    openedAt: existing?.openedAt ?? iso,
    playedAt: existing?.playedAt ?? null,
    favorite: existing?.favorite ?? false,
    practice: existing ? existing.practice : practice,
    thumbnail: existing?.thumbnail,
    level: estimateLevel(doc),
  };
}

// ── Difficulty ────────────────────────────────────────────────────────────────

export const LEVEL_NAMES = [
  "Beginner",
  "Elementary",
  "Intermediate",
  "Upper intermediate",
  "Advanced",
];

/** Sharps or flats in the key signature (G major / E minor: 1) */
export function keyAccidentals(key: KeySignature | null): number {
  if (!key) return 0;
  const major = ["C", "G", "D", "A", "E", "B", "F#", "C#", "F", "Bb", "Eb", "Ab", "Db", "Gb", "Cb"];
  const minor = ["A", "E", "B", "F#", "C#", "G#", "D#", "A#", "D", "G", "C", "F", "Bb", "Eb", "Ab"];
  const name = key.key.replace("♯", "#").replace("♭", "b");
  const i = (key.scale === "minor" ? minor : major).findIndex(
    (k) => k.toLowerCase() === name.toLowerCase()
  );
  if (i < 0) return 0;
  return i <= 7 ? i : i - 7;
}

/**
 * A rough difficulty, 1 to 5, from what makes a piece hard to play: how many
 * notes a second, the biggest chord in one hand, how far it ranges over the
 * keyboard and how many sharps or flats. A hint for choosing what to practise,
 * not a grade.
 */
export function estimateLevel(doc: Pick<MusicDocument, "notes" | "keySignature">): number {
  const notes = doc.notes;
  if (!notes.length) return 1;
  const start = Math.min(...notes.map((n) => n.startSeconds));
  const end = Math.max(...notes.map((n) => n.endSeconds));
  // Moments a second when something is played: a chord, or both hands
  // together, is one moment
  const onsets = new Set(notes.map((n) => n.startSeconds.toFixed(2))).size;
  const perSecond = onsets / Math.max(1, end - start);
  const chords = new Map<string, number>();
  for (const n of notes) {
    const k = `${n.hand}:${n.startSeconds.toFixed(2)}`;
    chords.set(k, (chords.get(k) ?? 0) + 1);
  }
  const biggestChord = Math.max(...chords.values());
  const range = Math.max(...notes.map((n) => n.midi)) - Math.min(...notes.map((n) => n.midi));
  const accidentals = keyAccidentals(doc.keySignature);

  const points =
    [3, 4.5, 6, 8].filter((t) => perSecond >= t).length +
    (biggestChord >= 4 ? 2 : biggestChord === 3 ? 1 : biggestChord === 2 ? 0.5 : 0) +
    (range >= 48 ? 1.5 : range >= 36 ? 1 : range >= 24 ? 0.5 : 0) +
    (accidentals >= 4 ? 1 : accidentals >= 2 ? 0.5 : 0);
  return Math.min(5, Math.max(1, 1 + Math.round(points / 2)));
}

export type LibrarySort = "recent" | "title" | "added" | "level";

/** The songs you imported: the app's own exercises are kept in the same store
 * (for their practice settings and edits) but have their own screen */
export const importedSongs = (entries: SongEntry[]): SongEntry[] =>
  entries.filter((e) => !isExerciseId(e.id));

/** The library as shown: filtered by the search text and favourites, then sorted */
export function visibleSongs(
  entries: SongEntry[],
  { query = "", favoritesOnly = false, sort = "recent" } = {}
): SongEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (e: SongEntry) => {
    const text = `${e.title} ${e.composer ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const list = importedSongs(entries).filter((e) => (!favoritesOnly || e.favorite) && matches(e));
  const byTitle = (a: SongEntry, b: SongEntry) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true });
  if (sort === "title") return list.sort(byTitle);
  // Easiest first; songs not estimated yet at the end
  if (sort === "level")
    return list.sort((a, b) => (a.level ?? 9) - (b.level ?? 9) || byTitle(a, b));
  const key: keyof SongEntry = sort === "added" ? "addedAt" : "openedAt";
  return list.sort((a, b) => String(b[key]).localeCompare(String(a[key])) || byTitle(a, b));
}

/** "today", "yesterday", "3 days ago", "2 weeks ago", or the date */
export function relativeDay(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((day(now) - day(then)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 28) {
    const weeks = Math.floor(days / 7);
    return weeks === 1 ? "last week" : `${weeks} weeks ago`;
  }
  return then.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: then.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

/** 96.5 -> "1:37" */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// ── IndexedDB ─────────────────────────────────────────────────────────────────

/**
 * Open the database, creating or upgrading it. Version 1 had only the session
 * store with the last song: that song becomes the library's first entry.
 */
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const tx = req.transaction!;
      if (!db.objectStoreNames.contains(SESSION_STORE)) db.createObjectStore(SESSION_STORE);
      if (!db.objectStoreNames.contains(SONGS_STORE)) db.createObjectStore(SONGS_STORE);
      if (!db.objectStoreNames.contains(LIBRARY_STORE)) db.createObjectStore(LIBRARY_STORE);
      if (!db.objectStoreNames.contains(TAKES_STORE)) db.createObjectStore(TAKES_STORE);
      const session = tx.objectStore(SESSION_STORE);
      const old = session.get(V1_LAST_DOCUMENT_KEY);
      old.onsuccess = () => {
        const doc = old.result as MusicDocument | undefined;
        if (!isRestorable(doc ?? null)) return;
        const entry = entryFromDocument(doc!, null, DEFAULT_PRACTICE);
        tx.objectStore(SONGS_STORE).put(doc, entry.id);
        tx.objectStore(LIBRARY_STORE).put(entry, entry.id);
        session.put(entry.id, LAST_SONG_KEY);
        session.delete(V1_LAST_DOCUMENT_KEY);
      };
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB blocked"));
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(
  stores: string[],
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => Promise<T>
): Promise<T> {
  const db = await openDb();
  try {
    const tx = db.transaction(stores, mode);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    const result = await fn(tx);
    await done;
    return result;
  } finally {
    db.close();
  }
}

export async function listSongs(): Promise<SongEntry[]> {
  try {
    if (typeof indexedDB === "undefined") return [];
    return await run([LIBRARY_STORE], "readonly", (tx) =>
      request(tx.objectStore(LIBRARY_STORE).getAll() as IDBRequest<SongEntry[]>)
    );
  } catch {
    return [];
  }
}

export async function loadSong(id: string): Promise<MusicDocument | null> {
  try {
    if (typeof indexedDB === "undefined") return null;
    const doc = await run([SONGS_STORE], "readonly", (tx) =>
      request(tx.objectStore(SONGS_STORE).get(id) as IDBRequest<MusicDocument | undefined>)
    );
    return isRestorable(doc ?? null) ? (doc as MusicDocument) : null;
  } catch {
    return null;
  }
}

/** Save a song and its card (the document is only written when given) */
export async function saveSong(entry: SongEntry, doc?: MusicDocument): Promise<void> {
  try {
    await run([LIBRARY_STORE, SONGS_STORE], "readwrite", async (tx) => {
      tx.objectStore(LIBRARY_STORE).put(entry, entry.id);
      if (doc) tx.objectStore(SONGS_STORE).put(doc, entry.id);
    });
  } catch {
    /* quota exceeded / private mode - the song just won't be kept */
  }
}

export async function deleteSong(id: string): Promise<void> {
  try {
    const stores = [LIBRARY_STORE, SONGS_STORE, TAKES_STORE, SESSION_STORE];
    await run(stores, "readwrite", async (tx) => {
      tx.objectStore(TAKES_STORE).delete(id);
      tx.objectStore(LIBRARY_STORE).delete(id);
      tx.objectStore(SONGS_STORE).delete(id);
      const session = tx.objectStore(SESSION_STORE);
      if ((await request(session.get(LAST_SONG_KEY))) === id) session.delete(LAST_SONG_KEY);
    });
  } catch {
    /* nothing to delete */
  }
}

/** The takes kept of a song, in the order they were played */
export async function loadTakes(songId: string): Promise<Take[]> {
  try {
    if (typeof indexedDB === "undefined") return [];
    const takes = await run([TAKES_STORE], "readonly", (tx) =>
      request(tx.objectStore(TAKES_STORE).get(songId) as IDBRequest<Take[] | undefined>)
    );
    return takes ?? [];
  } catch {
    return [];
  }
}

/** Change the takes kept of a song; false if they couldn't be written */
export async function changeTakes(
  songId: string,
  change: (kept: Take[]) => Take[]
): Promise<boolean> {
  try {
    await run([TAKES_STORE], "readwrite", async (tx) => {
      const store = tx.objectStore(TAKES_STORE);
      const kept = (await request(store.get(songId))) as Take[] | undefined;
      const next = change(kept ?? []);
      if (next.length) store.put(next, songId);
      else store.delete(songId);
    });
    return true;
  } catch {
    return false;
  }
}

/** Takes from two places, each once, in the order they were played */
export const mergeTakes = (here: Take[], more: Take[]): Take[] =>
  [...new Map([...more, ...here].map((t) => [t.id, t])).values()].sort((a, b) =>
    a.at.localeCompare(b.at)
  );

export async function getLastSongId(): Promise<string | null> {
  try {
    if (typeof indexedDB === "undefined") return null;
    const id = await run([SESSION_STORE], "readonly", (tx) =>
      request(tx.objectStore(SESSION_STORE).get(LAST_SONG_KEY))
    );
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

export async function setLastSongId(id: string | null): Promise<void> {
  try {
    await run([SESSION_STORE], "readwrite", async (tx) => {
      const s = tx.objectStore(SESSION_STORE);
      if (id) s.put(id, LAST_SONG_KEY);
      else s.delete(LAST_SONG_KEY);
    });
  } catch {
    /* ignore */
  }
}

/**
 * Ask the browser to keep the library: without this, Safari may clear a
 * site's storage after some days without a visit (an installed PWA is
 * exempt). Silent where it's granted automatically; harmless if refused.
 */
export function requestPersistentStorage(): void {
  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    /* not supported */
  }
}
