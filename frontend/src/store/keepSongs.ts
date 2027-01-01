/** Remembers the settings, the songs in the library and how each was being practised */
import bus from "../engine/EventBus";
import type { MusicDocument } from "@bach-to-basics/shared";
import { isRestorable, saveSettings } from "./persistence";
import {
  DEFAULT_PRACTICE,
  entryFromDocument,
  getLastSongId,
  requestPersistentStorage,
  saveSong,
  setLastSongId,
  type SongEntry,
  type SongPractice,
} from "./library";
import { songFingerprint } from "../utils/bestScores";
import { isExerciseId } from "../utils/exerciseId";
import { layoutFor, type AppSettings } from "./settings";
import { useAppStore } from "./useAppStore";

/**
 * While a few bars are practised (practiseBars.ts), their loop, speed and hands
 * are not the song's: these stay saved
 */
let held: Partial<AppSettings> | null = null;
export const holdPractice = (settings: typeof held) => {
  held = settings;
};

let settingsSaveTimer: ReturnType<typeof setTimeout> | undefined;
let docSaveTimer: ReturnType<typeof setTimeout> | undefined;
let practiceSaveTimer: ReturnType<typeof setTimeout> | undefined;
/** The song whose practice settings are in effect (applied when it loaded) */
let practiceSongId: string | null = null;

/** Starts remembering: the store calls this once, when it's ready */
export function keepSongs() {
  // Another piece: in the view its kind was last seen in. (Set here, first, so
  // it's in place wherever the piece came from)
  useAppStore.subscribe(({ document: doc, settings }, prev) => {
    if (!doc || doc.id === prev.document?.id) return;
    const layoutMode = layoutFor(doc, settings);
    if (layoutMode !== settings.layoutMode)
      useAppStore.setState((s) => ({ settings: { ...s.settings, layoutMode } }));
  });

  useAppStore.subscribe((state, prev) => {
    if (state.settings !== prev.settings) {
      clearTimeout(settingsSaveTimer);
      settingsSaveTimer = setTimeout(
        () => saveSettings({ ...useAppStore.getState().settings, ...held }),
        300
      );
    }
    // Only fully imported songs go into the library; later updates (sheet music
    // arriving from the backend, generated fingering, edits) re-save the song.
    if (state.document !== prev.document && isRestorable(state.document)) {
      clearTimeout(docSaveTimer);
      docSaveTimer = setTimeout(() => void keepDocumentInLibrary(), 500);
    }
    // The open song remembers its practice settings
    if (
      state.document &&
      state.document.id === practiceSongId &&
      !held &&
      (state.tempoMultiplier !== prev.tempoMultiplier ||
        state.loopStart !== prev.loopStart ||
        state.loopEnd !== prev.loopEnd ||
        state.video !== prev.video ||
        state.settings.transposeSemitones !== prev.settings.transposeSemitones)
    ) {
      clearTimeout(practiceSaveTimer);
      practiceSaveTimer = setTimeout(() => void savePractice(), 500);
    }
    // Last practised: when it starts playing
    if (state.status === "playing" && prev.status !== "playing" && state.document)
      void touchSong(state.document.id, "playedAt");
  });

  bus.on("document:loaded", ({ id }) => {
    if (id === practiceSongId) return; // the same song again (e.g. its notes arrived)
    practiceSongId = id;
    const entry = useAppStore.getState().library.find((e) => e.id === id);
    applyPractice(entry?.practice ?? DEFAULT_PRACTICE);
    if (entry) {
      void touchSong(id, "openedAt");
      void setLastSongId(id);
    }
  });
}

function currentPractice(): SongPractice {
  const s = useAppStore.getState();
  return {
    transposeSemitones: s.settings.transposeSemitones,
    tempoMultiplier: s.tempoMultiplier,
    loopStart: s.loopStart,
    loopEnd: s.loopEnd,
    video: s.video,
  };
}

/** Put the open song's practice settings in effect (a new song starts fresh) */
function applyPractice(p: SongPractice) {
  const st = useAppStore.getState();
  if (st.settings.transposeSemitones !== p.transposeSemitones)
    st.updateSettings({ transposeSemitones: p.transposeSemitones });
  if (st.tempoMultiplier !== p.tempoMultiplier) st.setTempoMultiplier(p.tempoMultiplier);
  if (st.loopStart !== p.loopStart || st.loopEnd !== p.loopEnd)
    st.setLoopPoints(p.loopStart, p.loopEnd);
  st.setVideo(p.video ?? null);
}

/** The open song was closed: its practice settings stop applying */
export function closePractice() {
  practiceSongId = null;
  applyPractice(DEFAULT_PRACTICE);
}

function putEntry(entry: SongEntry) {
  useAppStore.setState((s) => ({
    library: s.library.some((e) => e.id === entry.id)
      ? s.library.map((e) => (e.id === entry.id ? entry : e))
      : [...s.library, entry],
  }));
}

async function touchSong(id: string, field: "openedAt" | "playedAt") {
  const entry = useAppStore.getState().library.find((e) => e.id === id);
  if (!entry) return;
  const updated = { ...entry, [field]: new Date().toISOString() };
  putEntry(updated);
  await saveSong(updated);
}

async function savePractice() {
  const { document: doc, library } = useAppStore.getState();
  const entry = doc && library.find((e) => e.id === doc.id);
  if (!entry || doc.id !== practiceSongId || held) return;
  const updated = { ...entry, practice: currentPractice() };
  putEntry(updated);
  await saveSong(updated);
}

/**
 * Save the open song in the library. A song imported again (same notes as a
 * song already there) opens the library's copy instead, with its fingering
 * edits, annotations and practice settings.
 */
async function keepDocumentInLibrary() {
  const { document: doc, library } = useAppStore.getState();
  if (!isRestorable(doc)) return;
  const existing = library.find((e) => e.id === doc.id) ?? null;
  // (exercises and imported songs never stand in for each other)
  if (!existing && !isExerciseId(doc.id)) {
    const fingerprint = songFingerprint(doc.notes);
    const copy = library.find((e) => e.fingerprint === fingerprint && !isExerciseId(e.id));
    if (copy) {
      await useAppStore.getState().openSong(copy.id);
      useAppStore.setState({
        notice: `"${copy.title}" is already in your library: opened it with your edits.`,
      });
      return;
    }
  }
  const entry = entryFromDocument(doc, existing, currentPractice());
  putEntry(entry);
  await saveSong(entry, doc);
  if (!existing) {
    await setLastSongId(doc.id);
    requestPersistentStorage();
  }
}

/**
 * A slow import that's done after another song was opened goes to the library:
 * it doesn't take the place of what's being played.
 */
export async function keepForLater(doc: MusicDocument) {
  const fingerprint = songFingerprint(doc.notes);
  const { library } = useAppStore.getState();
  const copy = library.find((e) => e.fingerprint === fingerprint && !isExerciseId(e.id));
  if (!copy) {
    const entry = entryFromDocument(doc, null, DEFAULT_PRACTICE);
    putEntry(entry);
    await saveSong(entry, doc);
  }
  useAppStore.setState({ notice: `"${(copy ?? doc).title}" is ready in your library.` });
}

/** At startup: read the library and reopen the song from the previous visit. */
export async function restoreLastDocument(): Promise<void> {
  const started = () => useAppStore.setState({ starting: false });
  // The start screen never waits long, even if the browser's storage hangs
  const timer = setTimeout(started, 1500);
  try {
    await reopenLast();
  } finally {
    clearTimeout(timer);
    started();
  }
}

/** The song being reopened as the app starts, until it's seen to work */
const REOPENING_KEY = "b2b-reopening";

/**
 * A song that freezes the app would freeze it again on every visit, as it's
 * reopened by itself. So one that didn't get through the last start isn't.
 */
function startedBadly(id: string): boolean {
  try {
    const failed = localStorage.getItem(REOPENING_KEY) === id;
    if (failed) {
      localStorage.removeItem(REOPENING_KEY);
      return true;
    }
    localStorage.setItem(REOPENING_KEY, id);
    // Neither comes while the app is frozen
    const works = () => localStorage.removeItem(REOPENING_KEY);
    setTimeout(works, 6000);
    window.addEventListener("pagehide", works, { once: true });
  } catch {
    /* storage unavailable: then no song is reopened either */
  }
  return false;
}

async function reopenLast(): Promise<void> {
  await useAppStore.getState().refreshLibrary();
  const id = await getLastSongId();
  const { document: open, library } = useAppStore.getState();
  const last = library.find((e) => e.id === id);
  if (!id || open || !last) return;
  if (startedBadly(id)) {
    await setLastSongId(null);
    useAppStore.setState({
      loadError: `"${last.title}" stopped the app last time, so it wasn't opened again. It's still in your library.`,
    });
    return;
  }
  await useAppStore.getState().openSong(id);
}
