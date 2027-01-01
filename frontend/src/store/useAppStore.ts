import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { syncEngine } from "../engine/SyncEngine";
import bus from "../engine/EventBus";
import type { MusicDocument, PlaybackStatus, Finger, InkMark } from "@bach-to-basics/shared";
import { transposeMusicXml } from "../utils/transposeXml";
import { askServer, NO_SERVER } from "../utils/askServer";
import { HAS_SERVER } from "../utils/site";
import { openError, scoreText, tameScore } from "../utils/openedFile";
import { loadSettings } from "./persistence";
import { deleteSong, listSongs, loadSong, saveSong, type SongEntry } from "./library";
import { startTestRun } from "../engine/TestRun";
import { newId } from "../utils/id";
import { editFinger, revertFingerEdits as revertDocFingerEdits } from "../utils/fingerEdits";
import type { TestHand, TestResult, TestTotals } from "../engine/TestScorer";
import {
  bestScoreKey,
  recordTestResult,
  songFingerprint,
  type BestScore,
} from "../utils/bestScores";
import { heicToJpeg, isHeic } from "../utils/fileKinds";
import { transposeMidiFile } from "../utils/exportTranspose";
import { midiAsFixed } from "../utils/fixedMidi";
import { buildPractice, practiceHands, practiceId, type PracticeSpec } from "../utils/sightReading";
import { isExerciseId } from "../utils/exerciseId";
import { abcTunes, type AbcTune } from "../utils/abcTunes";
import { loadStudy, studyId, type Study } from "../utils/studies";
import type { SongVideo } from "../utils/videoSync";
import { closePractice, keepForLater, keepSongs } from "./keepSongs";
import { fingerSongInWorker, parseMidiInWorker } from "./songWorkers";
import { exportName, renderSong, triggerDownload, writeMp3 } from "../utils/songAudio";
import { applyFingeringFromXml } from "../utils/xmlFingering";
import { fetchMidiFromXml, fetchMusicXml, writeSheetFor } from "./songScore";
import {
  DEFAULT_SETTINGS,
  THEME_STORAGE_KEY,
  knownLayout,
  layoutFor,
  type AppSettings,
} from "./settings";

/** Practice: the player; Library: your songs; Exercises: scales, chords and
 * reading, made by the app; Stats: your practice time */
export type AppMode = "practice" | "library" | "exercises" | "stats";

/** "unsupported": the browser has no Web MIDI; "blocked": it refused access */
export type MidiProblem = { kind: "unsupported" | "blocked"; message: string };
export { computeMeasureSeconds, keySignatureToLabel } from "@bach-to-basics/shared";
export type { InstrumentId } from "../engine/AudioEngine";
export { INSTRUMENT_LABELS } from "../engine/AudioEngine";

/** Undo / redo of annotation changes, for the song that is open (not saved). */
export interface InkHistory {
  docId: string | null;
  past: InkMark[][];
  future: InkMark[][];
}

const INK_HISTORY_LIMIT = 100;

export type TestState =
  | { phase: "setup" }
  | { phase: "running"; hands: TestHand[]; live: TestTotals }
  | {
      phase: "results";
      hands: TestHand[];
      result: TestResult;
      tempoPct: number;
      section: "piece" | "loop";
      /** Best score for this song, hands and section before this run (null: first run) */
      previousBest: BestScore | null;
      isNewBest: boolean;
    };

export interface AppState {
  // ── Document ─────────────────────────────────────────────────────────────
  document: MusicDocument | null;
  isLoadingDocument: boolean;
  /** Still finding out whether there's a song to reopen: no start screen yet */
  starting: boolean;
  /** Why the open song's sheet music couldn't be written; null while it is, or once it's there */
  sheetProblem: string | null;
  /** True while finger numbers are being worked out */
  isGeneratingFingering: boolean;
  /** True while the PDF is being made */
  isExportingPdf: boolean;
  /** True while MP3 export is in flight */
  isExportingMp3: boolean;
  isExportingWav: boolean;
  loadError: string | null;
  /** The "Paste music" dialog is open */
  pasteOpen: boolean;
  setPasteOpen: (open: boolean) => void;
  /** Non-null during slow imports (e.g. OMR) to show a descriptive message */
  loadingMessage: string | null;
  /** How far a slow import is, 0 to 1, when that's known */
  loadingProgress: number | null;
  /** A short message that isn't an error (e.g. "already in your library") */
  notice: string | null;

  // ── Library ──────────────────────────────────────────────────────────────
  /** Every song kept on this device (the cards; full songs load on open) */
  library: SongEntry[];
  /** The app's mode, in the header's switcher: Practice is where it opens */
  appMode: AppMode;

  // ── Playback ─────────────────────────────────────────────────────────────
  status: PlaybackStatus;
  currentSeconds: number;
  tempoMultiplier: number;
  loopStart: number | null;
  loopEnd: number | null;
  waitMode: boolean;
  /** The open song's YouTube video, matched to its bars */
  video: SongVideo | null;
  /** The video is on screen, and playback follows it */
  videoOn: boolean;

  // ── Settings ─────────────────────────────────────────────────────────────
  settings: AppSettings;

  // ── MIDI device ──────────────────────────────────────────────────────────
  midiDeviceName: string | null;
  /** It can play the app's notes, not only send its own */
  midiCanPlay: boolean;
  midiEnabled: boolean;
  /** Why there's no MIDI at all: the browser has none, or blocked access */
  midiProblem: MidiProblem | null;

  // ── Test Mode ────────────────────────────────────────────────────────────
  testState: TestState | null;
  /** The last Test of the open song, to show its mistakes on the sheet */
  testReview: { docId: string; result: TestResult } | null;
  reviewOpen: boolean;
  /** Playing from memory: nothing may show the notes to come */
  fromMemory: boolean;

  // ── Annotations ──────────────────────────────────────────────────────────
  /** Drawing on the sheet: the Pencil (or mouse) draws instead of editing */
  inkMode: boolean;
  inkHistory: InkHistory;

  // ── Actions ──────────────────────────────────────────────────────────────
  loadMidiFile: (file: File) => Promise<void>;
  loadMusicXmlFile: (file: File) => Promise<void>;
  /** ABC notation: made into MusicXML, then opened like one */
  loadAbcFile: (file: File) => Promise<void>;
  /** The tunes of an ABC file, waiting for one to be chosen */
  pendingTunes: AbcTune[] | null;
  /** Close the choice of tune; with a tune, open it */
  finishTuneChoice: (tune: AbcTune | null) => void;
  /** Sheet music read by OMR: a PDF, or a photo / scan of a page */
  loadScanFile: (file: File) => Promise<void>;
  /** A PDF is read straight away; a photo or screenshot first opens the crop dialog */
  openScanFile: (file: File) => void;
  /** The photo / screenshot waiting in the crop dialog, if any */
  pendingScan: File | null;
  /** Close the crop dialog; with a file, read it */
  finishScanCrop: (file: File | null) => void;
  loadAudioFile: (file: File) => Promise<void>;
  generateFingering: () => Promise<void>;
  /** Set (or clear, with null) the finger of one note, e.g. from the Pencil on the sheet */
  setNoteFinger: (noteId: string, finger: Finger | null) => void;
  /** Undo every hand edit to finger numbers in the current song */
  revertFingerEdits: () => void;
  setInkMode: (on: boolean) => void;
  /** Replace the song's annotations (one undoable step) */
  setAnnotations: (next: InkMark[]) => void;
  undoInk: () => void;
  redoInk: () => void;
  exportMidi: () => void;
  exportMusicXml: () => void;
  exportPdf: () => Promise<void>;
  exportMp3: () => Promise<void>;
  exportWav: () => Promise<void>;
  play: () => void;
  pause: () => void;
  stop: () => void;
  seek: (seconds: number) => void;
  setTempoMultiplier: (v: number) => void;
  setLoopPoints: (start: number | null, end: number | null) => void;
  setWaitMode: (on: boolean) => void;
  setVideo: (video: SongVideo | null) => void;
  setActiveHands: (hands: Set<"left" | "right">) => void;
  setMetronome: (on: boolean) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetSettings: () => void;
  setMidiDevice: (name: string | null, canPlay?: boolean) => void;
  setMidiProblem: (problem: MidiProblem | null) => void;
  clearLoadError: () => void;
  clearNotice: () => void;
  setAppMode: (mode: AppMode) => void;
  /** Re-read the library from storage */
  refreshLibrary: () => Promise<void>;
  /** Open a song from the library, with its practice settings */
  openSong: (id: string) => Promise<void>;
  /** Ask the server for the sheet music of the open song, if it has none */
  writeSheet: () => void;
  /** Open a scale, a chord, a sight-reading piece or a study, with its practice settings from last time */
  openExercise: (spec: PracticeSpec | Study) => Promise<void>;
  /** Rename a song or (un)mark it as a favourite */
  updateSong: (
    id: string,
    patch: Partial<Pick<SongEntry, "title" | "favorite" | "thumbnail" | "level">>
  ) => Promise<void>;
  /** Delete a song from the library (closing it if it is open) */
  removeSong: (id: string) => Promise<void>;
  syncEngineState: () => void;
  openTestSetup: () => void;
  startTest: (hands: TestHand[]) => void;
  cancelTest: () => void;
  closeTest: () => void;
  setReviewOpen: (on: boolean) => void;
}

/** While a few bars are practised (store/practiseBars.ts), Play plays their next pass */
let playInstead: (() => void) | null = null;
export const setPlayInstead = (play: (() => void) | null) => {
  playInstead = play;
};

/** Cancels the test run in progress, if any. */
let cancelTestRun: (() => void) | null = null;

/** The photo or PDF a score was read from is kept with it up to this size */
const MAX_ORIGINAL_BYTES = 25 * 1024 * 1024;

/** Push every engine-relevant setting to the SyncEngine (startup and reset). */
function applySettingsToEngine(st: AppSettings) {
  syncEngine.setTranspose(st.transposeSemitones);
  syncEngine.setCountInBars(st.countInBars);
  syncEngine.setSpeedTrainer(st.speedTrainer);
  syncEngine.setActiveHands(st.activeHands);
  syncEngine.setHandVolume(st.handVolume);
  syncEngine.setWaitForHand(st.waitForHand);
  syncEngine.setRequireHeldNotes(st.waitRequireHeld);
  syncEngine.setTrillFromAbove(st.trillFromAbove);
  syncEngine.setPlayFilePedal(st.playFilePedal);
  syncEngine.setInstrument(st.instrument).catch(console.warn);
  syncEngine.audio.setOnPiano(st.soundOnPiano);
  syncEngine.setRenderOffset(st.renderOffset);
  // Metronome is applied on play(): turning it on creates a Tone synth, which
  // must not happen before a user gesture.
}

/** Those parts of the store, redrawing only when one of them changes (not at every step of the time) */
export function useAppState<K extends keyof AppState>(...keys: K[]): Pick<AppState, K> {
  return useAppStore(
    useShallow((s) => Object.fromEntries(keys.map((k) => [k, s[k]])) as Pick<AppState, K>)
  );
}

export const useAppStore = create<AppState>((set, get) => {
  // Subscribe to SyncEngine state changes --> push into Zustand
  syncEngine.onStateChange((s) => {
    set({
      status: s.status,
      currentSeconds: s.currentSeconds,
      tempoMultiplier: s.tempoMultiplier,
      loopStart: s.loopStart,
      loopEnd: s.loopEnd,
      waitMode: s.waitMode,
    });
  });

  // Speed trainer: keep currentPct in sync when the engine steps the tempo
  bus.on("speedTrainer:stepped", ({ currentPct }) => {
    set((s) => ({
      tempoMultiplier: currentPct / 100,
      settings: {
        ...s.settings,
        speedTrainer: { ...s.settings.speedTrainer, currentPct },
      },
    }));
  });

  /** One ABC tune, made into MusicXML and opened like it: named by its own
   *  title (T:), else the file's */
  const openAbcTune = async (abc: string, fallbackTitle: string) => {
    set({ isLoadingDocument: true, loadError: null });
    try {
      const { abcToMusicXml } = await import("../utils/abc");
      const tune = abcToMusicXml(abc);
      if (!tune)
        throw new Error(
          "Couldn't read the ABC notation. Check that it has a K: (key) line and notes."
        );
      const name = (tune.title || fallbackTitle) + ".musicxml";
      await get().loadMusicXmlFile(new File([tune.xml], name, { type: "application/xml" }));
    } catch (err) {
      set({
        isLoadingDocument: false,
        loadError: err instanceof Error ? err.message : "Couldn't read the ABC notation.",
      });
    }
  };

  return {
    document: null,
    isLoadingDocument: false,
    starting: true,
    sheetProblem: null,
    isGeneratingFingering: false,
    isExportingPdf: false,
    isExportingMp3: false,
    isExportingWav: false,
    loadError: null,
    pasteOpen: false,
    setPasteOpen: (pasteOpen) => set({ pasteOpen }),
    loadingMessage: null,
    loadingProgress: null,
    notice: null,
    library: [],
    appMode: "practice",
    pendingScan: null,
    pendingTunes: null,
    status: "stopped",
    currentSeconds: 0,
    tempoMultiplier: 1.0,
    loopStart: null,
    loopEnd: null,
    waitMode: false,
    video: null,
    videoOn: false,
    settings: knownLayout(loadSettings(DEFAULT_SETTINGS)),
    midiDeviceName: null,
    midiCanPlay: false,
    midiEnabled: false,
    midiProblem: null,
    testState: null,
    testReview: null,
    reviewOpen: false,
    fromMemory: false,
    inkMode: false,
    inkHistory: { docId: null, past: [], future: [] },

    loadMidiFile: async (file: File) => {
      set({ isLoadingDocument: true, loadError: null });

      try {
        const rawBuffer = await file.arrayBuffer();
        const id = newId();
        // M4 - strip path separators, control chars; cap length
        const rawTitle = file.name.replace(/\.midi?$/i, "");
        const title = rawTitle.replace(/[\x00-\x1f\x7f/\\]/g, "").slice(0, 200) || "Untitled";

        // Slice a copy BEFORE transferring - postMessage() detaches (empties) the original
        const bufferForXml = rawBuffer.slice(0);

        // Parse in Web Worker (transfers rawBuffer ownership)
        const doc = await parseMidiInWorker(rawBuffer, id, title, "file");
        set({ document: doc });
        await syncEngine.loadDocument(doc);

        // Its sheet music is written in the worker. If it couldn't be, the server
        // may manage (non-blocking), using the copy
        if (!doc.musicXml) void fetchMusicXml(bufferForXml, doc);
      } catch (err) {
        set({ loadError: openError(err) });
      } finally {
        set({ isLoadingDocument: false });
      }
    },

    loadAbcFile: async (file: File) => {
      const tunes = abcTunes(await file.text());
      if (tunes.length > 1) set({ pendingTunes: tunes, loadError: null });
      else await openAbcTune(tunes[0]?.text ?? "", file.name.replace(/\.abc$/i, ""));
    },

    finishTuneChoice: (tune) => {
      set({ pendingTunes: null });
      if (tune) void openAbcTune(tune.text, tune.title);
    },

    loadMusicXmlFile: async (file: File) => {
      set({ isLoadingDocument: true, loadError: null });
      try {
        const id = newId();
        // M4 - strip path separators, control chars; cap length
        const rawTitle = file.name.replace(/\.(xml|musicxml|mxl)$/i, "");
        const title = rawTitle.replace(/[\x00-\x1f\x7f/\\]/g, "").slice(0, 200) || "Untitled";
        const xmlBytes = await file.arrayBuffer();

        // For .mxl (ZIP-compressed MusicXML) decompress in the browser so we
        // always end up with a plain XML string.  This is more reliable than
        // relying on AlphaTab's internal ZIP reader (errors are swallowed there
        // and produce a silent blank sheet view).
        let musicXml: string;
        if (file.name.toLowerCase().endsWith(".mxl")) {
          const { extractXmlFromMxl } = await import("../utils/mxlExtract");
          musicXml = await extractXmlFromMxl(xmlBytes);
        } else {
          musicXml = scoreText(xmlBytes);
        }
        musicXml = tameScore(musicXml);

        // Stub document - sheet music renders immediately via musicXml string
        const doc: import("@bach-to-basics/shared").MusicDocument = {
          id,
          title,
          sourceType: "musicxml",
          musicXml,
          midiBuffer: null,
          notes: [],
          tempoMap: [{ tick: 0, bpm: 120 }],
          timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
          totalDuration: 0,
          ppq: 480,
          keySignature: null,
          youtubeId: null,
          youtubeSyncOffset: 0,
          fingeringVersion: "none",
        };

        set({ document: doc });
        await syncEngine.loadDocument(doc);

        // Fetch MIDI from backend for playback + falling notes (non-blocking).
        // For .mxl files we send the already-extracted plain XML string (re-encoded
        // to UTF-8) with a .xml extension, so the backend gets clean MusicXML rather
        // than the ZIP container. This avoids cross-staff voice-duplication artefacts
        // that music21 can produce when it parses a compressed .mxl directly.
        const xmlBytesForBackend =
          musicXml && file.name.toLowerCase().endsWith(".mxl")
            ? new TextEncoder().encode(musicXml).buffer
            : xmlBytes;
        const filenameForBackend = file.name.toLowerCase().endsWith(".mxl")
          ? file.name.replace(/\.mxl$/i, ".xml")
          : file.name;
        fetchMidiFromXml(xmlBytesForBackend, filenameForBackend, doc, id).catch(console.warn);
      } catch (err) {
        set({ loadError: openError(err) });
      } finally {
        set({ isLoadingDocument: false });
      }
    },

    openScanFile: (file: File) => {
      if (!HAS_SERVER) {
        set({ loadError: NO_SERVER });
        return;
      }
      if (/\.pdf$/i.test(file.name)) void get().loadScanFile(file);
      else set({ pendingScan: file, loadError: null });
    },

    finishScanCrop: (file: File | null) => {
      set({ pendingScan: null });
      if (file) void get().loadScanFile(file);
    },

    loadScanFile: async (file: File) => {
      const id = newId();
      // M4 - strip path separators and control chars; cap length
      const rawTitle = file.name.replace(/\.(pdf|png|jpe?g|tiff?|heic|heif)$/i, "");
      const title = rawTitle.replace(/[\x00-\x1f\x7f/\\]/g, "").slice(0, 200) || "Untitled";
      const openBefore = get().document?.id;
      // A PDF, or a photo / scan of a page (PNG, JPG, TIFF, HEIC)
      const isImage = !/\.pdf$/i.test(file.name);

      set({
        isLoadingDocument: true,
        loadingMessage: "Reading sheet music\u2026",
        loadError: null,
      });

      try {
        // iPad photos are HEIC: the browser turns them into a JPEG first
        const upload = isHeic(file) ? await heicToJpeg(file) : file;
        const form = new FormData();
        form.append("file", upload, upload.name);

        // OMR can take 10-120 s; no client-side fetch timeout -
        // the server's subprocess timeout is the effective limit.
        const res = await askServer(isImage ? "/api/omr/image2midi" : "/api/omr/pdf2midi", {
          method: "POST",
          body: form,
        });

        const { musicxml, midi_b64 } = (await res.json()) as {
          musicxml: string;
          midi_b64: string;
          filename: string;
        };

        // Decode base64 MIDI
        const binaryStr = atob(midi_b64);
        const midiBytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) midiBytes[i] = binaryStr.charCodeAt(i);
        const midiBuffer = midiBytes.buffer;
        const bufferForDoc = midiBuffer.slice(0);

        // Parse notes from MIDI (same Web Worker path as loadMidiFile)
        const doc = await parseMidiInWorker(midiBuffer, id, title);

        // Attach MusicXML so sheet music renders immediately alongside playback.
        // sourceType "musicxml" tells AlphaTab to render the score.
        doc.musicXml = musicxml;
        doc.sourceType = "musicxml";

        // Preserve any printed fingerings Audiveris detected on the page
        // (uncommon but possible for well-scanned editorial scores).
        let manualFingeringsFound = false;
        if (musicxml) {
          const notesWithFingerings = applyFingeringFromXml(doc.notes, musicxml);
          if (notesWithFingerings.some((n) => n.finger !== null)) {
            doc.notes = notesWithFingerings;
            doc.fingeringVersion = "manual";
            manualFingeringsFound = true;
          }
        }

        // Keep what was read, to check the sheet music against (not huge PDFs)
        const original =
          upload.size <= MAX_ORIGINAL_BYTES
            ? {
                name: upload.name,
                type: upload.type || (isImage ? "image/jpeg" : "application/pdf"),
                data: await upload.arrayBuffer(),
              }
            : undefined;
        const finalDoc = { ...doc, midiBuffer: bufferForDoc, original };
        if (get().document?.id !== openBefore) return await keepForLater(finalDoc);
        set((s) => ({
          document: finalDoc,
          settings: manualFingeringsFound ? { ...s.settings, showFingering: true } : s.settings,
        }));
        await syncEngine.loadDocument(finalDoc);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ loadError: msg });
      } finally {
        set({ isLoadingDocument: false, loadingMessage: null });
      }
    },

    loadAudioFile: async (file: File) => {
      const id = newId();
      const openBefore = get().document?.id;
      const rawTitle = file.name.replace(/\.(mp3|wav|m4a|ogg|flac|aac)$/i, "");
      const title = rawTitle.replace(/[\x00-\x1f\x7f/\\]/g, "").slice(0, 200) || "Untitled";

      set({
        isLoadingDocument: true,
        loadingMessage: "Getting ready to listen",
        loadingProgress: 0,
        loadError: null,
      });

      try {
        const { recordingToMidi } = await import("../engine/Recording");
        const midiBuffer = await recordingToMidi(file, (loadingProgress) => {
          if (loadingProgress > 0)
            set({ loadingMessage: "Listening to the recording", loadingProgress });
        });
        // The notes' MIDI goes the same way as a .mid file
        const bufferForDoc = midiBuffer.slice(0);
        const heard = await parseMidiInWorker(midiBuffer, id, title, "recording");
        if (!heard.notes.length) throw new Error("No notes were heard in this recording.");
        // With its beats found it's a score already; without, the server writes one
        const doc = heard.musicXml ? heard : { ...heard, midiBuffer: bufferForDoc };
        if (get().document?.id !== openBefore) return await keepForLater(doc);

        set({ document: doc });
        await syncEngine.loadDocument(doc);

        if (!doc.musicXml) void fetchMusicXml(bufferForDoc.slice(0), doc);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ loadError: msg });
      } finally {
        set({ isLoadingDocument: false, loadingMessage: null, loadingProgress: null });
      }
    },

    setNoteFinger: (noteId, finger) => {
      const doc = get().document;
      if (!doc) return;
      const updated = editFinger(doc, noteId, finger);
      if (updated === doc) return;
      set((s) => ({
        document: updated,
        // A finger just written should be visible
        settings: finger !== null ? { ...s.settings, showFingering: true } : s.settings,
      }));
      syncEngine.updateDocumentNotes(updated.notes);
    },

    revertFingerEdits: () => {
      const doc = get().document;
      if (!doc?.fingerSnapshot) return;
      const updated = revertDocFingerEdits(doc);
      set({ document: updated });
      syncEngine.updateDocumentNotes(updated.notes);
    },

    setInkMode: (on) =>
      set((s) => ({
        inkMode: on,
        ...(on && { reviewOpen: false }),
        // Drawing shows the annotations, even if they were hidden
        settings:
          on && !s.settings.showAnnotations ? { ...s.settings, showAnnotations: true } : s.settings,
      })),

    setAnnotations: (next) => {
      const doc = get().document;
      if (!doc) return;
      const current = doc.annotations ?? [];
      if (next === current) return;
      const h = get().inkHistory;
      const past = h.docId === doc.id ? h.past : [];
      set({
        document: { ...doc, annotations: next },
        inkHistory: {
          docId: doc.id,
          past: [...past, current].slice(-INK_HISTORY_LIMIT),
          future: [],
        },
      });
    },

    undoInk: () => {
      const doc = get().document;
      const h = get().inkHistory;
      if (!doc || h.docId !== doc.id || !h.past.length) return;
      const previous = h.past[h.past.length - 1];
      set({
        document: { ...doc, annotations: previous },
        inkHistory: {
          docId: doc.id,
          past: h.past.slice(0, -1),
          future: [doc.annotations ?? [], ...h.future],
        },
      });
    },

    redoInk: () => {
      const doc = get().document;
      const h = get().inkHistory;
      if (!doc || h.docId !== doc.id || !h.future.length) return;
      const [next, ...rest] = h.future;
      set({
        document: { ...doc, annotations: next },
        inkHistory: { docId: doc.id, past: [...h.past, doc.annotations ?? []], future: rest },
      });
    },

    generateFingering: async () => {
      const { document: doc } = get();
      if (!doc?.notes.length) return;

      set({ isGeneratingFingering: true, loadError: null });
      try {
        // Only the score's own fingers stay; earlier generated ones and edits go
        const bare = doc.notes.map((n) => ({ ...n, finger: null }));
        const written = doc.musicXml ? applyFingeringFromXml(bare, doc.musicXml) : bare;
        const updatedNotes = await fingerSongInWorker(written);

        // Guard: don't overwrite if the user loaded a different document while we waited
        const { document: currentDoc } = get();
        if (currentDoc?.id === doc.id && currentDoc.version === doc.version) {
          // Note: `musicXml` stays as it is - fingerings are a piano-keyboard-only overlay.
          const updatedDoc = {
            ...currentDoc,
            notes: updatedNotes,
            fingeringVersion: "auto" as const,
            // Generated fingers are the new "original": earlier hand edits are gone
            fingerSnapshot: undefined,
          };
          set((s) => ({
            document: updatedDoc,
            settings: { ...s.settings, showFingering: true },
          }));
          // Hand SyncEngine the updated notes WITHOUT resetting playback -
          // notes already scheduled within the lookahead window keep their
          // old (no-finger) values, but everything beyond it picks up the
          // new fingerings. This lets the user keep playing through Generate.
          syncEngine.updateDocumentNotes(updatedNotes);
        }
      } catch (err) {
        set({ loadError: openError(err) });
      } finally {
        set({ isGeneratingFingering: false });
      }
    },

    // ── Export ──────────────────────────────────────────────────────────────
    // All made here, without the server.
    // MP3 and WAV render the song offline with smplr (renderSong).
    // With Transpose on, every export is in the key the song is played in.

    exportMidi: () => {
      const { document: doc, settings } = get();
      if (!doc?.midiBuffer) return;
      const { transposeSemitones: t, useFlats } = settings;
      const file = midiAsFixed(doc) ?? doc.midiBuffer;
      const midi = t ? transposeMidiFile(file, t, useFlats) : file;
      triggerDownload(
        new Blob([midi as BlobPart], { type: "audio/midi" }),
        `${exportName(doc, settings)}.midi`
      );
    },

    exportMusicXml: () => {
      const { document: doc, settings } = get();
      if (!doc?.musicXml) return;
      const { transposeSemitones, useFlats } = settings;
      triggerDownload(
        new Blob([transposeMusicXml(doc.musicXml, transposeSemitones, useFlats)], {
          type: "application/vnd.recordare.musicxml+xml",
        }),
        `${exportName(doc, settings)}.musicxml`
      );
    },

    exportPdf: async () => {
      const { document: doc, settings } = get();
      if (!doc?.musicXml) return;

      set({ isExportingPdf: true, loadError: null });
      try {
        const { scoreToPdf } = await import("../utils/scorePdf");
        const { transposeSemitones, useFlats } = settings;
        const xml = transposeMusicXml(doc.musicXml, transposeSemitones, useFlats);
        const blob = await scoreToPdf(xml, doc.title);
        triggerDownload(blob, `${exportName(doc, settings)}.pdf`);
      } catch (err) {
        console.warn(err);
        set({ loadError: "Couldn't make the PDF. Print can save the sheet music as one." });
      } finally {
        set({ isExportingPdf: false });
      }
    },

    exportMp3: async () => {
      const { document: doc } = get();
      if (!doc?.notes || doc.notes.length === 0) return;

      set({ isExportingMp3: true, loadError: null });
      try {
        // Rendered with the instrument chosen for playback, in the key played
        const { settings } = get();
        const mp3 = await writeMp3((await renderSong(doc, settings)).audioBuffer);
        triggerDownload(mp3, `${exportName(doc, settings)}.mp3`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ loadError: msg });
      } finally {
        set({ isExportingMp3: false });
      }
    },

    exportWav: async () => {
      const { document: doc } = get();
      if (!doc?.notes || doc.notes.length === 0) return;

      set({ isExportingWav: true, loadError: null });
      try {
        // Same render as the MP3, saved as is
        const { settings } = get();
        triggerDownload(
          (await renderSong(doc, settings)).toWav16(),
          `${exportName(doc, settings)}.wav`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ loadError: msg });
      } finally {
        set({ isExportingWav: false });
      }
    },

    play: () => {
      if (playInstead) return playInstead();
      const { settings, status } = get();
      // Speed trainer: seed the engine's current state before play
      if (settings.speedTrainer.enabled) {
        const st = settings.speedTrainer;
        // If stopped (fresh start), reset to startPct; otherwise keep current
        const currentPct = status === "stopped" ? st.startPct : st.currentPct;
        syncEngine.setSpeedTrainer({ ...st, currentPct });
        syncEngine.setTempoMultiplier(currentPct / 100);
        set((s) => ({
          tempoMultiplier: currentPct / 100,
          settings: {
            ...s.settings,
            speedTrainer: { ...s.settings.speedTrainer, currentPct },
          },
        }));
      }
      if (syncEngine.state.metronomeEnabled !== settings.metronomeEnabled)
        syncEngine.setMetronome(settings.metronomeEnabled);
      void syncEngine.play();
    },
    pause: () => syncEngine.pause(),
    stop: () => syncEngine.stop(),
    seek: (seconds) => syncEngine.seek(seconds),

    setTempoMultiplier: (v) => {
      syncEngine.setTempoMultiplier(v);
      set({ tempoMultiplier: v });
    },

    setLoopPoints: (start, end) => {
      syncEngine.setLoopPoints(start, end);
      set({ loopStart: start, loopEnd: end });
    },

    setVideo: (video) => set({ video }),

    setWaitMode: (on) => {
      syncEngine.setWaitMode(on);
      set({ waitMode: on });
    },

    setMetronome: (on) => {
      syncEngine.setMetronome(on);
      set((s) => ({ settings: { ...s.settings, metronomeEnabled: on } }));
    },

    setActiveHands: (hands) => {
      syncEngine.setActiveHands(hands);
      set((s) => ({
        settings: { ...s.settings, activeHands: hands },
      }));
    },

    updateSettings: (patch) => {
      set((s) => {
        const settings = { ...s.settings, ...patch };
        if (patch.layoutMode) {
          if (s.document && isExerciseId(s.document.id))
            settings.exerciseLayoutMode = patch.layoutMode;
          else settings.songLayoutMode = patch.layoutMode;
        }
        return { settings };
      });
      // Sync practice settings to the engine immediately
      if ("transposeSemitones" in patch && patch.transposeSemitones !== undefined)
        syncEngine.setTranspose(patch.transposeSemitones);
      if ("countInBars" in patch && patch.countInBars !== undefined)
        syncEngine.setCountInBars(patch.countInBars);
      if ("speedTrainer" in patch && patch.speedTrainer !== undefined)
        syncEngine.setSpeedTrainer(patch.speedTrainer);
      if ("handVolume" in patch && patch.handVolume !== undefined)
        syncEngine.setHandVolume(patch.handVolume);
      if ("instrument" in patch && patch.instrument !== undefined)
        syncEngine.setInstrument(patch.instrument).catch(console.warn);
      if ("soundOnPiano" in patch && patch.soundOnPiano !== undefined)
        syncEngine.audio.setOnPiano(patch.soundOnPiano);
      if ("waitForHand" in patch && patch.waitForHand !== undefined)
        syncEngine.setWaitForHand(patch.waitForHand);
      if ("waitRequireHeld" in patch && patch.waitRequireHeld !== undefined)
        syncEngine.setRequireHeldNotes(patch.waitRequireHeld);
      if ("trillFromAbove" in patch && patch.trillFromAbove !== undefined)
        syncEngine.setTrillFromAbove(patch.trillFromAbove);
      if ("playFilePedal" in patch && patch.playFilePedal !== undefined)
        syncEngine.setPlayFilePedal(patch.playFilePedal);
      if ("renderOffset" in patch && patch.renderOffset !== undefined)
        syncEngine.setRenderOffset(patch.renderOffset);

      // Persist theme choice across reloads. localStorage write is fire-and-forget;
      // private/incognito mode can throw, in which case the choice just won't persist.
      if ("theme" in patch && (patch.theme === "dark" || patch.theme === "light")) {
        try {
          window.localStorage.setItem(THEME_STORAGE_KEY, patch.theme);
        } catch {
          /* localStorage unavailable - ignore */
        }
      }
    },

    resetSettings: () => {
      // Keep the current theme: it has its own toggle and storage
      set((s) => {
        const settings = knownLayout({ ...DEFAULT_SETTINGS, theme: s.settings.theme });
        if (s.document) settings.layoutMode = layoutFor(s.document, settings);
        return { settings };
      });
      applySettingsToEngine(DEFAULT_SETTINGS);
      syncEngine.setMetronome(DEFAULT_SETTINGS.metronomeEnabled);
    },

    setMidiDevice: (name, canPlay = false) =>
      set({ midiDeviceName: name, midiEnabled: name !== null, midiCanPlay: canPlay }),
    setMidiProblem: (problem) => set({ midiProblem: problem }),

    clearLoadError: () => set({ loadError: null }),
    clearNotice: () => set({ notice: null }),

    setAppMode: (mode) => {
      // The other modes show cards from the library: bring them up to date
      if (mode !== "practice") void get().refreshLibrary();
      set({ appMode: mode });
    },

    refreshLibrary: async () => {
      set({ library: await listSongs() });
    },

    openSong: async (id) => {
      const doc = await loadSong(id);
      if (!doc) {
        set({ loadError: "Couldn't open this song: it's no longer on this device." });
        await get().refreshLibrary();
        return;
      }
      set({ document: doc, appMode: "practice", loadError: null });
      await syncEngine.loadDocument(doc);
      // An import whose sheet music hadn't arrived before it was closed
      get().writeSheet();
    },

    writeSheet: () => {
      const { document: doc } = get();
      if (doc && !doc.musicXml && !doc.mxlBuffer && doc.midiBuffer)
        void writeSheetFor(doc, doc.midiBuffer);
    },

    openExercise: async (spec) => {
      const study = spec.kind === "study";
      const id = study ? studyId(spec) : practiceId(spec);
      const known = get().library.some((e) => e.id === id);
      const kept = known ? await loadSong(id) : null;
      // Fingers or drawings of your own: that copy. Else it's made again, so
      // a correction to the app's exercises reaches the ones already opened.
      // (A study may come without fingers: the ones generated for it stay)
      const edited =
        !!kept &&
        (!!kept.fingerSnapshot ||
          !!kept.versions ||
          !!kept.annotations?.length ||
          (study && kept.fingeringVersion === "auto"));
      let doc: MusicDocument;
      try {
        doc = edited ? kept : study ? await loadStudy(spec) : buildPractice(spec);
      } catch {
        set({ loadError: "Couldn't open this study. Check your connection and try again." });
        return;
      }
      // A hand switched off earlier would leave a one-hand exercise silent
      const { activeHands } = get().settings;
      const played = study ? (["right", "left"] as const) : practiceHands(spec);
      if (played.some((h) => !activeHands.has(h)))
        get().setActiveHands(new Set([...activeHands, ...played]));
      set((s) => ({
        document: doc,
        appMode: "practice",
        loadError: null,
        // The fingering is the point of a scale: shown the first time.
        // (A sight-reading piece has none, nor do some studies)
        settings:
          known || doc.fingeringVersion === "none" || spec.kind === "sight"
            ? s.settings
            : { ...s.settings, showFingering: true },
      }));
      await syncEngine.loadDocument(doc);
    },

    updateSong: async (id, patch) => {
      const entry = get().library.find((e) => e.id === id);
      if (!entry) return;
      const title = patch.title
        ?.replace(/[\x00-\x1f\x7f]/g, "")
        .trim()
        .slice(0, 200);
      const updated: SongEntry = {
        ...entry,
        ...patch,
        title: title || entry.title,
      };
      set((s) => ({ library: s.library.map((e) => (e.id === id ? updated : e)) }));
      // The song's own title is shown in the bottom bar and used for exports
      const open = get().document;
      if (open?.id === id && open.title !== updated.title) {
        set({ document: { ...open, title: updated.title } });
        return; // saved with the document
      }
      const doc = updated.title !== entry.title ? await loadSong(id) : null;
      await saveSong(updated, doc ? { ...doc, title: updated.title } : undefined);
    },

    removeSong: async (id) => {
      if (get().document?.id === id) {
        syncEngine.stop();
        set({ document: null });
        closePractice();
      }
      set((s) => ({ library: s.library.filter((e) => e.id !== id) }));
      await deleteSong(id);
    },

    openTestSetup: () => {
      if (get().testState?.phase === "running") return;
      set({ testState: { phase: "setup" } });
    },

    startTest: (hands) => {
      const { document: doc, loopStart, loopEnd, waitMode, settings, tempoMultiplier } = get();
      if (!doc || doc.notes.length === 0 || hands.length === 0) return;
      cancelTestRun?.();
      syncEngine.stop();

      // A test is played straight through: no wait mode, and the tested hands
      // must be visible. Always at least one bar of count-in.
      const restoreWait = waitMode;
      if (waitMode) get().setWaitMode(false);
      const active = settings.activeHands;
      if (hands.some((h) => !active.has(h))) get().setActiveHands(new Set([...active, ...hands]));
      syncEngine.setCountInBars(Math.max(1, settings.countInBars) as 1 | 2);
      if (syncEngine.state.metronomeEnabled !== settings.metronomeEnabled)
        syncEngine.setMetronome(settings.metronomeEnabled);

      const isLoop = loopStart !== null && loopEnd !== null && loopEnd > loopStart;
      const restore = () => {
        cancelTestRun = null;
        syncEngine.setCountInBars(get().settings.countInBars);
        if (restoreWait) get().setWaitMode(true);
      };

      set({
        testState: { phase: "running", hands, live: { correct: 0, missed: 0, wrong: 0, score: 0 } },
        reviewOpen: false,
      });
      cancelTestRun = startTestRun({
        hands: new Set(hands),
        fromSeconds: isLoop ? loopStart : 0,
        toSeconds: isLoop ? loopEnd : doc.totalDuration,
        onUpdate: (live) => {
          const ts = get().testState;
          if (ts?.phase === "running") set({ testState: { ...ts, live } });
        },
        onFinish: (result) => {
          restore();
          const tempoPct = Math.round(tempoMultiplier * 100);
          const key = bestScoreKey(
            songFingerprint(doc.notes),
            hands,
            isLoop ? { from: loopStart, to: loopEnd } : null
          );
          const { previousBest, isNewBest } = recordTestResult(key, {
            score: result.score,
            tempoPct,
          });
          set({
            testReview: { docId: doc.id, result },
            testState: {
              phase: "results",
              hands,
              result,
              tempoPct,
              section: isLoop ? "loop" : "piece",
              previousBest,
              isNewBest,
            },
          });
        },
        onCancel: () => {
          restore();
          set({ testState: null });
        },
      });
    },

    cancelTest: () => {
      // Stopping playback cancels the run (TestRun listens for it)
      if (cancelTestRun) syncEngine.stop();
      else set({ testState: null });
    },

    closeTest: () => {
      if (get().testState?.phase !== "running") set({ testState: null });
    },

    setReviewOpen: (on) => {
      if (on) {
        get().closeTest();
        if (get().inkMode) get().setInkMode(false);
        // The mistakes are marked on the sheet
        const { layoutMode } = get().settings;
        if (layoutMode !== "sheet" && layoutMode !== "all")
          get().updateSettings({ layoutMode: "sheet" });
      }
      set({ reviewOpen: on });
    },

    syncEngineState: () => {
      const s = syncEngine.state;
      set({
        status: s.status,
        currentSeconds: s.currentSeconds,
        tempoMultiplier: s.tempoMultiplier,
        loopStart: s.loopStart,
        loopEnd: s.loopEnd,
        waitMode: s.waitMode,
      });
    },
  };
});

// Settings were read from storage when the store was created; sync the engine.
applySettingsToEngine(useAppStore.getState().settings);
keepSongs();
