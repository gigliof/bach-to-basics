import type { SheetTurn } from "../utils/sheetPages";
import type { PianoTheme } from "../components/PianoKeyboard/keyLooks";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { syncEngine } from "../engine/SyncEngine";
import bus from "../engine/EventBus";
import type {
  MusicDocument,
  PlaybackStatus,
  NoteEvent,
  Finger,
  InkColor,
  InkMark,
  InkShapeKind,
  InkStampKind,
} from "@bach-to-basics/shared";
import { createPlayer, type InstrumentId } from "../engine/AudioEngine";
import { applyFingeringMarks, type FingeringMark } from "../utils/fingeringMarks";
import { transposeMusicXml } from "../utils/transposeXml";
import type { Mp3Answer, Mp3Request } from "../workers/mp3.worker";
import type { RenderResult } from "smplr";
import { askServer, NO_SERVER, UNUSUAL_SCORE } from "../utils/askServer";
import { HAS_SERVER } from "../utils/site";
import { openError, scoreText, tameScore } from "../utils/openedFile";
import { isRestorable, loadSettings, saveSettings } from "./persistence";
import {
  DEFAULT_PRACTICE,
  deleteSong,
  entryFromDocument,
  getLastSongId,
  listSongs,
  loadSong,
  requestPersistentStorage,
  saveSong,
  setLastSongId,
  type SongEntry,
  type SongPractice,
} from "./library";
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
import { transposeMidiFile, transposedFileSuffix } from "../utils/exportTranspose";
import { normalizePeak } from "../utils/audioLevel";
import { midiAsFixed } from "../utils/fixedMidi";
import type { PitchColorMode } from "../utils/pitchColors";
import { buildPractice, practiceHands, practiceId, type PracticeSpec } from "../utils/sightReading";
import { isExerciseId } from "../utils/exerciseId";
import { abcTunes, type AbcTune } from "../utils/abcTunes";
import { ornamentsOf } from "../utils/ornaments";
import { playScore } from "../utils/scoreDocument";
import { loadStudy, studyId, type Study } from "../utils/studies";
import type { SongVideo } from "../utils/videoSync";

/** Practice: the player; Library: your songs; Exercises: scales, chords and
 * reading, made by the app; Stats: your practice time */
export type AppMode = "practice" | "library" | "exercises" | "stats";

/** "unsupported": the browser has no Web MIDI; "blocked": it refused access */
export type MidiProblem = { kind: "unsupported" | "blocked"; message: string };
export { computeMeasureSeconds, keySignatureToLabel } from "@bach-to-basics/shared";
export type { InstrumentId } from "../engine/AudioEngine";
export { INSTRUMENT_LABELS } from "../engine/AudioEngine";

/** Which visual effect plays when a note reaches the hit line. */
export type ImpactStyle = "off" | "bloom" | "side" | "trail" | "glow" | "ripple";

/** How the falling notes are drawn: with a pen line, or as plain bars */
export type NoteStyle = "pen" | "clean";

/** Which pitch classes to show in the falling-notes view */
export type NoteFilter = "all" | "white" | "black" | "c_only";

/** Layout mode - which panels are visible */
export type LayoutMode = "falling" | "sheet" | "all";

/**
 * Color theme for falling notes (and keyboard highlights).
 * - violet  : all notes violet (default, no hand separation)
 * - classic : left=blue, right=red (hand-aware)
 * - ocean   : cyan palette
 * - forest  : green palette
 * - custom  : user-defined colors via CustomColors
 */
export type ColorTheme = "violet" | "classic" | "ocean" | "forest" | "cascade" | "custom";

/** Per-channel colors for the custom theme (hex strings, e.g. "#3b82f6"). */
export interface CustomColors {
  leftHand: string;
  rightHand: string;
  unknown: string;
}

/** Pre-built color values matching each named preset (used to seed the custom picker). */
export const COLOR_PRESET_VALUES: Record<Exclude<ColorTheme, "custom">, CustomColors> = {
  violet: { leftHand: "#8f86d8", rightHand: "#eaab5c", unknown: "#aaa2e0" }, // violet + apricot
  classic: { leftHand: "#759fe0", rightHand: "#e58383", unknown: "#a597d9" }, // blue + rose
  ocean: { leftHand: "#5fa5cf", rightHand: "#ee9a72", unknown: "#82bad8" }, // sky + peach
  forest: { leftHand: "#75b588", rightHand: "#ae90dd", unknown: "#98c9a6" }, // sage + lilac
  cascade: { leftHand: "#a184da", rightHand: "#5dbccd", unknown: "#b59fe2" }, // lavender + aqua
};

/** Which keys receive note-name labels on the piano keyboard */
export type NoteLabelMode = "none" | "c_only" | "white" | "black" | "all";

export interface SpeedTrainerSettings {
  enabled: boolean;
  startPct: number; // 0-100
  endPct: number; // 0-100
  stepPct: number; // increment per loop
  currentPct: number; // current ramp position
}

export type InkToolChoice = "pen" | "highlighter" | "stamp" | "text" | "shape" | "eraser";

/** Undo / redo of annotation changes, for the song that is open (not saved). */
export interface InkHistory {
  docId: string | null;
  past: InkMark[][];
  future: InkMark[][];
}

const INK_HISTORY_LIMIT = 100;

export interface AppSettings {
  showFingering: boolean;
  /** Also overlay finger digits on falling-note bars (default off - adds visual clutter) */
  showFingeringOnNotes: boolean;
  /** Illustrated hands playing on the keyboard, in every view (default on) */
  showHands: boolean;
  /** Finger numbers above the hands' fingertips (default off) */
  showHandFingerNumbers: boolean;
  showHandColors: boolean;
  useFlats: boolean;
  viewportSeconds: number; // FallingNotes lookahead window
  theme: "dark" | "light";
  activeHands: Set<"left" | "right">;
  volume: number; // 0-1
  noteFilter: NoteFilter;
  colorTheme: ColorTheme;
  customColors: CustomColors;
  /** The view showing: of these two, the one for what's open */
  layoutMode: LayoutMode;
  /** The view last chosen for your songs ("": saved before the two were apart) */
  songLayoutMode: LayoutMode | "";
  /** The same for exercises, studies and sight-reading, which are there to be read */
  exerciseLayoutMode: LayoutMode;
  metronomeEnabled: boolean;
  // ── New settings ──────────────────────────────────────────────────────────
  /** Note labels on the piano keyboard */
  noteLabelMode: NoteLabelMode;
  /** Note labels on the falling notes bars */
  fallingNotesLabelMode: NoteLabelMode;
  /** Note names on the sheet music noteheads */
  sheetNoteLabelMode: NoteLabelMode;
  /** Colour notes by pitch: off, on the sheet, or also falling notes and keys */
  pitchColors: PitchColorMode;
  /** Chord names above the staff, detected where 3+ notes are struck together */
  sheetChordNames: boolean;
  /** How the sheet follows the music (utils/sheetPages.ts) */
  sheetTurn: SheetTurn;
  /** The piano's left pedal turns the page, while the app isn't playing */
  pedalTurnsPage: boolean;
  pianoTheme: PianoTheme;
  /** Flat or 3D keyboard; the hands always play on the 3D one */
  keyboardStyle: "2d" | "3d";
  /** A burst of light around a key when it's struck, on the 3D keyboard (default off) */
  keySplash: boolean;
  showGrid: boolean;
  showMeasureNums: boolean;
  transposeSemitones: number; // -6..+6
  speedTrainer: SpeedTrainerSettings;
  countInBars: 0 | 1 | 2;
  /** Which visual effect plays when a note reaches the hit line */
  impactStyle: ImpactStyle;
  sheetMusicWhiteBackground: boolean;
  // ── MIDIano-inspired additions ────────────────────────────────────────────
  /** Scroll wheel on the falling notes canvas seeks playback position */
  scrollToSeek: boolean;
  /** Minimum pixel height for note bars (prevents staccato notes becoming invisible) */
  minNoteHeight: number; // 4-24
  /** Border-radius for note bar corners (0 = sharp, 12 = pill) */
  noteCornerRadius: number; // 0-12
  /** Draw faint horizontal lines at each beat and measure boundary */
  showBeatLines: boolean;
  /** Show sustain pedal (CC64) regions as semi-transparent bands */
  showSustainPedal: boolean;
  /** Per-hand volume multiplier (0 = silent, 1 = full) */
  handVolume: { left: number; right: number };
  /** Active instrument for audio playback */
  instrument: InstrumentId;
  /** Playback follows the sustain pedal written in the file */
  playFilePedal: boolean;
  /** Which hand(s) trigger wait-mode pauses ("both" = default, all hands) */
  waitForHand: "left" | "right" | "both";
  /** Wait mode also pauses when a note that should still sound was let go early */
  waitRequireHeld: boolean;
  /** Trills start on the note above, as in Bach, not on the written one */
  trillFromAbove: boolean;
  /** Live accuracy pill while playing along outside Test Mode */
  showLiveAccuracy: boolean;
  /** Draw a colored outline stroke around falling note bars */
  showNoteOutline: boolean;
  noteStyle: NoteStyle;
  // ── MIDIano live-app additions ────────────────────────────────────────────
  /** Shift audio scheduling by ±ms to compensate for audio interface latency (positive = play earlier) */
  renderOffset: number; // -200..+200 ms
  /** Keep a ghost indicator for notes that have ended while sustain pedal is held */
  showSustainedNotes: boolean;
  // ── Annotations (drawn on the sheet music) ────────────────────────────────
  showAnnotations: boolean;
  inkTool: InkToolChoice;
  penColor: InkColor;
  highlighterColor: InkColor;
  /** 0 = fine, 1 = medium, 2 = bold */
  penSize: number;
  highlighterSize: number;
  /** The symbol the stamp tool places, its colour and size (0-2) */
  stamp: InkStampKind;
  stampColor: InkColor;
  stampSize: number;
  textColor: InkColor;
  textSize: number;
  shape: InkShapeKind;
  shapeColor: InkColor;
  shapeSize: number;
}

/** Test Mode: setup screen, a run in progress, or the results screen. */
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
  setMidiDevice: (name: string | null) => void;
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

/** And their loop, speed and hands are not the song's: these stay saved */
let held: Partial<AppSettings> | null = null;
export const holdPractice = (settings: typeof held) => {
  held = settings;
};

/** Cancels the test run in progress, if any. */
let cancelTestRun: (() => void) | null = null;

/** The photo or PDF a score was read from is kept with it up to this size */
const MAX_ORIGINAL_BYTES = 25 * 1024 * 1024;

/** localStorage key for persisting the user's theme choice across reloads. */
const THEME_STORAGE_KEY = "b2b-theme";

/**
 * Initial theme: the user's saved choice (localStorage), otherwise light.
 * New users always start on the light theme, whatever their device's setting.
 *
 * Runs at module load (before React mounts) so the first paint is correct -
 * no flash of wrong theme on reload. index.html applies the same rule even
 * earlier, before the bundle loads.
 */
function getInitialTheme(): "dark" | "light" {
  if (typeof window === "undefined") return "light";

  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    /* localStorage may throw in private/incognito mode */
  }

  return "light";
}

/** A view this version doesn't have (saved by another build) falls back to the default. */
function knownLayout(settings: AppSettings): AppSettings {
  const known: LayoutMode[] = ["falling", "sheet", "all"];
  const or = (mode: LayoutMode | "", fallback: LayoutMode) =>
    known.includes(mode as LayoutMode) ? (mode as LayoutMode) : fallback;
  const layoutMode = or(settings.layoutMode, "falling");
  return {
    ...settings,
    layoutMode,
    songLayoutMode: or(settings.songLayoutMode, layoutMode),
    exerciseLayoutMode: or(settings.exerciseLayoutMode, "sheet"),
  };
}

/** The view to open a document in: exercises and your songs each keep their own */
export function layoutFor(doc: MusicDocument, settings: AppSettings): LayoutMode {
  return isExerciseId(doc.id)
    ? settings.exerciseLayoutMode
    : settings.songLayoutMode || settings.layoutMode;
}

export const DEFAULT_SETTINGS: AppSettings = {
  showFingering: false,
  showFingeringOnNotes: false,
  showHands: true,
  showHandFingerNumbers: false,
  showHandColors: true,
  useFlats: false,
  viewportSeconds: 4.0,
  theme: getInitialTheme(),
  activeHands: new Set(["left", "right"]),
  volume: 0.8,
  noteFilter: "all",
  colorTheme: "cascade",
  customColors: { leftHand: "#a184da", rightHand: "#5dbccd", unknown: "#b59fe2" },
  layoutMode: "falling",
  songLayoutMode: "",
  exerciseLayoutMode: "sheet",
  metronomeEnabled: false,
  // ── New defaults ──────────────────────────────────────────────────────────
  noteLabelMode: "c_only",
  fallingNotesLabelMode: "all",
  sheetNoteLabelMode: "none",
  pitchColors: "off",
  sheetChordNames: false,
  sheetTurn: "scroll",
  pedalTurnsPage: false,
  pianoTheme: "white",
  keyboardStyle: "3d",
  keySplash: false,
  showGrid: true,
  showMeasureNums: true,
  transposeSemitones: 0,
  speedTrainer: { enabled: false, startPct: 60, endPct: 100, stepPct: 5, currentPct: 60 },
  countInBars: 0,
  impactStyle: "off" as ImpactStyle,
  sheetMusicWhiteBackground: false,
  // ── MIDIano-inspired additions ────────────────────────────────────────────
  scrollToSeek: false,
  minNoteHeight: 8,
  noteCornerRadius: 4,
  showBeatLines: true,
  showSustainPedal: false,
  handVolume: { left: 1, right: 1 },
  // ── "Consider later" additions ────────────────────────────────────────────
  instrument: "grand" as InstrumentId,
  waitForHand: "both" as "left" | "right" | "both",
  waitRequireHeld: false,
  trillFromAbove: false,
  playFilePedal: true,
  showLiveAccuracy: false,
  showNoteOutline: false,
  noteStyle: "pen",
  // ── MIDIano live-app additions ────────────────────────────────────────────
  renderOffset: 0,
  showSustainedNotes: false,
  showAnnotations: true,
  inkTool: "pen",
  penColor: "ink",
  highlighterColor: "yellow",
  penSize: 1,
  highlighterSize: 1,
  stamp: "mf",
  stampColor: "ink",
  stampSize: 1,
  textColor: "ink",
  textSize: 1,
  shape: "ellipse",
  shapeColor: "red",
  shapeSize: 1,
};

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
      syncEngine.play();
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

    setMidiDevice: (name) => set({ midiDeviceName: name, midiEnabled: name !== null }),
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

// ── Remember settings and the last song ──────────────────────────────────────

// Settings were read from storage when the store was created; sync the engine.
applySettingsToEngine(useAppStore.getState().settings);

let settingsSaveTimer: ReturnType<typeof setTimeout> | undefined;
let docSaveTimer: ReturnType<typeof setTimeout> | undefined;
let practiceSaveTimer: ReturnType<typeof setTimeout> | undefined;
/** The song whose practice settings are in effect (applied when it loaded) */
let practiceSongId: string | null = null;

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
function closePractice() {
  practiceSongId = null;
  applyPractice(DEFAULT_PRACTICE);
}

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
async function keepForLater(doc: MusicDocument) {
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

// ── Helpers ──────────────────────────────────────────────────────────────────

/** `sheet`: what to write its sheet music from, if there's none (midi.worker.ts) */
function parseMidiInWorker(
  buffer: ArrayBuffer,
  id: string,
  title: string,
  sheet?: "file" | "recording"
): Promise<MusicDocument> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/midi.worker.ts", import.meta.url), {
      type: "module",
    });

    // M3 - kill the worker if it hangs (e.g. malformed MIDI, infinite loop)
    const timeout = setTimeout(() => {
      worker.terminate();
      reject(new Error("MIDI parsing timed out"));
    }, 30_000);

    worker.onmessage = (e) => {
      clearTimeout(timeout);
      worker.terminate();
      if (e.data.ok) resolve(e.data.doc as MusicDocument);
      else reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      clearTimeout(timeout);
      worker.terminate();
      reject(e);
    };
    worker.postMessage({ buffer, id, title, sheet }, [buffer]);
  });
}

/** `notes` with a finger on each (hands/fingering.ts) */
function fingerSongInWorker(notes: NoteEvent[]): Promise<NoteEvent[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/fingering.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (e: MessageEvent<{ notes: NoteEvent[] }>) => {
      worker.terminate();
      resolve(e.data.notes);
    };
    worker.onerror = (e) => {
      e.preventDefault();
      worker.terminate();
      reject(new Error("Finger numbers couldn't be generated."));
    };
    worker.postMessage({ notes });
  });
}

// ── Export helpers ────────────────────────────────────────────────────────────

/** Make a string safe for use as a filename: strip path separators, control chars,
 *  and characters disallowed on Windows. Browsers further sanitize on download. */
function safeFilename(name: string): string {
  return name.replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, "_").slice(0, 200) || "untitled";
}

/** An export's file name (no extension): the title, plus the key when transposed */
function exportName(doc: MusicDocument, settings: AppSettings): string {
  return safeFilename(
    doc.title +
      (doc.version ? ` (${doc.version})` : "") +
      transposedFileSuffix(doc.keySignature, settings.transposeSemitones, settings.useFlats)
  );
}

/**
 * The song rendered offline with a smplr instrument, in stereo
 * (used by the MP3 and WAV exports).
 */
async function renderSong(
  doc: MusicDocument,
  { instrument, transposeSemitones: transpose, trillFromAbove }: AppSettings
): Promise<RenderResult> {
  // Lazy-load smplr so this code path doesn't bloat the initial bundle
  // for users who never export.
  const { renderOffline, Scheduler } = await import("smplr");

  // Tail buffer so the final note's release isn't cut off + small lead-in
  // so the first note isn't clipped at sample 0.
  const RENDER_TAIL_SEC = 1.5;
  const RENDER_LEAD_SEC = 0.05;
  // Notes are scheduled in blocks this long, each a little before it starts
  const RENDER_BLOCK_SEC = 10;
  const RENDER_BLOCK_MARGIN_SEC = 1;

  const renderResult = await renderOffline(
    async (ctx) => {
      // === Working around a real bug in smplr's offline rendering ===
      //
      // smplr's default Scheduler uses setInterval to drain queued notes
      // whose `time` is outside its 200ms lookahead window. setInterval
      // callbacks NEVER fire during synchronous OfflineAudioContext
      // rendering, so any note past 200ms would be silently discarded
      // (you'd get a long silent WAV with only the very first beats
      // audible). The README's renderOffline example has the same bug.
      //
      // Workaround: construct our own Scheduler with a huge lookahead
      // (effectively infinite) so EVERY note falls within the synchronous
      // dispatch branch in Scheduler.schedule(). Every smplr instrument
      // takes a `scheduler` option, so the chosen one gets it too.
      const scheduler = Scheduler(ctx, { lookaheadMs: 86_400_000 });
      const player = await createPlayer(instrument, ctx, { scheduler });
      await player.ready;

      // Velocity/duration straight from the doc, in the key it's played in
      // (Transpose), like every export. Tempo and hand volumes are practice
      // settings, so they're left out: the song is rendered as written.
      const ornaments = ornamentsOf(doc, trillFromAbove);
      const startNote = (note: NoteEvent) => {
        const length = note.endSeconds - note.startSeconds;
        const parts = ornaments.get(note.id) ?? [{ midi: note.midi, at: 0 }];
        parts.forEach(({ midi, at }, i) =>
          player.start({
            note: Math.max(0, Math.min(127, midi + transpose)),
            velocity: note.velocity,
            time: RENDER_LEAD_SEC + note.startSeconds + at,
            duration: Math.max(0.05, (parts[i + 1]?.at ?? length) - at),
          })
        );
      };

      // Schedule the notes a block at a time while rendering, not all up
      // front: every note scheduled but not yet played is still processed on
      // each slice of audio, so scheduling them all made the render time grow
      // with the square of the length (a 7-minute piece took ~9 minutes). The
      // render pauses a little before each block to schedule it.
      const blocks: NoteEvent[][] = [];
      for (const note of doc.notes) {
        const i = Math.max(0, Math.floor(note.startSeconds / RENDER_BLOCK_SEC));
        (blocks[i] ??= []).push(note);
      }
      blocks[0]?.forEach(startNote);
      for (let i = 1; i < blocks.length; i++) {
        const block = blocks[i];
        if (!block) continue;
        const at = RENDER_LEAD_SEC + i * RENDER_BLOCK_SEC - RENDER_BLOCK_MARGIN_SEC;
        void ctx.suspend(at).then(() => {
          block.forEach(startNote);
          return ctx.resume();
        });
      }
    },
    {
      sampleRate: 44100,
      channels: 2,
      duration: RENDER_LEAD_SEC + doc.totalDuration + RENDER_TAIL_SEC,
    }
  );

  // Same peak level for every instrument (no clipping, none much quieter)
  const audio = renderResult.audioBuffer;
  normalizePeak(Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c)));

  return renderResult;
}

/** A sound as an MP3 file, written in a worker */
function writeMp3(audio: AudioBuffer): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/mp3.worker.ts", import.meta.url), {
      type: "module",
    });
    const fail = (why: string) => {
      console.warn("MP3 export:", why);
      worker.terminate();
      reject(new Error("The MP3 couldn't be made. Export it as WAV instead."));
    };
    worker.onmessage = ({ data }: MessageEvent<Mp3Answer>) => {
      if ("error" in data) return fail(data.error);
      worker.terminate();
      resolve(new Blob(data.mp3, { type: "audio/mpeg" }));
    };
    worker.onerror = (e) => {
      e.preventDefault();
      fail(e.message);
    };
    const channels = Array.from({ length: audio.numberOfChannels }, (_, c) =>
      audio.getChannelData(c)
    );
    worker.postMessage({ channels, sampleRate: audio.sampleRate } satisfies Mp3Request);
  });
}

/** Create an anchor, click it to trigger a download, then revoke the object URL. */
function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Defer revoke - some browsers race the download otherwise.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── Fingering helpers ─────────────────────────────────────────────────────────

const STEP_TO_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

function xmlStepToMidi(step: string, octave: number, alter: number): number {
  return (octave + 1) * 12 + (STEP_TO_SEMITONE[step] ?? 0) + Math.round(alter);
}

/**
 * Parse the fingering written in a MusicXML score and splice it into the existing NoteEvent array.
 *
 * Strategy: piano scores from music21 typically have ONE <part> with two
 * <staff> elements (staff 1 = treble = right, staff 2 = bass = left). We
 * bucket fingerings by per-note <staff>; for parts with no staff info we
 * fall back to the part's average MIDI pitch (≥60 → right). Then we match
 * by position index within each hand group: the i-th XML right-hand note
 * → the i-th NoteEvent whose `hand === "right"`.
 *
 * Pianoplayer encodes "anchored" fingers as circled glyphs (①-⑤); we
 * normalize those to plain digits.
 */
const CIRCLED_FINGER_TO_DIGIT: Record<string, string> = {
  "①": "1",
  "②": "2",
  "③": "3",
  "④": "4",
  "⑤": "5",
};

function applyFingeringFromXml(notes: NoteEvent[], annotatedXml: string): NoteEvent[] {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(annotatedXml, "application/xml");

  // Collect one mark per sounding note, in document order
  const marks: FingeringMark[] = [];

  const parts = Array.from(xmlDoc.querySelectorAll("part"));
  for (const part of parts) {
    const noteEls = Array.from(part.querySelectorAll("note"));

    // First pass: do these notes carry <staff> info? (typical for piano grand-staff)
    let hasStaff = false;
    let pitchSum = 0,
      pitchCount = 0;
    for (const el of noteEls) {
      if (el.querySelector("rest")) continue;
      if (el.querySelector("staff")) hasStaff = true;
      const step = el.querySelector("pitch > step")?.textContent ?? "";
      const octave = Number(el.querySelector("pitch > octave")?.textContent ?? 0);
      const alter = Number(el.querySelector("pitch > alter")?.textContent ?? 0);
      if (step) {
        pitchSum += xmlStepToMidi(step, octave, alter);
        pitchCount++;
      }
    }
    const fallbackHand: "left" | "right" =
      (pitchCount > 0 ? pitchSum / pitchCount : 60) >= 60 ? "right" : "left";

    // Second pass: bucket fingerings into the correct hand
    for (const el of noteEls) {
      if (el.querySelector("rest")) continue;
      // A tied continuation (e.g. a note crossing a barline) is a separate XML
      // note but the SAME note in MIDI - counting it would shift every later finger.
      if (el.querySelector('tie[type="stop"]')) continue;
      const step = el.querySelector("pitch > step")?.textContent ?? "";
      if (!step) continue; // unpitched
      const midi = xmlStepToMidi(
        step,
        Number(el.querySelector("pitch > octave")?.textContent ?? 0),
        Number(el.querySelector("pitch > alter")?.textContent ?? 0)
      );

      // Determine hand: prefer <staff> (1 = right/treble, 2 = left/bass), else fallback
      let handKey: "left" | "right" = fallbackHand;
      if (hasStaff) {
        const staff = Number(el.querySelector("staff")?.textContent ?? 1);
        handKey = staff === 2 ? "left" : "right";
      }

      const fingeringEl =
        el.querySelector("notations technical fingering") ??
        el.querySelector("notations fingering");
      const raw = fingeringEl?.textContent?.trim() ?? "";
      const normalized = CIRCLED_FINGER_TO_DIGIT[raw] ?? raw;
      const finger: Finger | null = /^[1-5]$/.test(normalized)
        ? (Number(normalized) as Finger)
        : null;
      marks.push({ hand: handKey, midi, finger });
    }
  }

  return applyFingeringMarks(notes, marks);
}

/** The server couldn't say how a score is played: work it out here */
async function playWithoutServer(doc: MusicDocument): Promise<void> {
  let played: MusicDocument | null = null;
  try {
    played = doc.musicXml ? playScore(doc.id, doc.title, doc.musicXml) : null;
  } catch (err) {
    console.warn(err);
  }
  if (useAppStore.getState().document?.id !== doc.id) return;
  if (!played?.notes.length) {
    useAppStore.setState({
      loadError: UNUSUAL_SCORE,
    });
    return;
  }
  const fingers = played.fingeringVersion === "manual";
  useAppStore.setState((s) => ({
    document: played,
    settings: fingers ? { ...s.settings, showFingering: true } : s.settings,
  }));
  await syncEngine.loadDocument(played);
}

async function fetchMidiFromXml(
  xmlBytes: ArrayBuffer,
  filename: string,
  doc: import("@bach-to-basics/shared").MusicDocument,
  id: string
): Promise<void> {
  const blob = new Blob([xmlBytes], { type: "application/xml" });
  const form = new FormData();
  form.append("file", blob, filename);

  let midiBuffer: ArrayBuffer;
  try {
    if (!HAS_SERVER) throw new Error("There's no server");
    const res = await fetch("/api/transcribe/musicxml2midi", { method: "POST", body: form });
    if (!res.ok) throw new Error(`The server answered ${res.status}`);
    midiBuffer = await res.arrayBuffer();
  } catch {
    await playWithoutServer(doc);
    return;
  }
  const bufferForDoc = midiBuffer.slice(0);

  // Parse notes from the returned MIDI
  const updatedDoc = await parseMidiInWorker(midiBuffer, id, doc.title);
  updatedDoc.musicXml = doc.musicXml;
  updatedDoc.sourceType = "musicxml";

  // Preserve editorial fingerings from the source MusicXML when present
  // (e.g. publisher scores from Henle, Barenreiter). Without this the
  // round-trip through MIDI would strip them, since MIDI has no fingering
  // field. Same matching helper as Generate - any standard <fingering>
  // elements with <staff> hints are honored.
  let manualFingeringsFound = false;
  if (doc.musicXml) {
    const notesWithFingerings = applyFingeringFromXml(updatedDoc.notes, doc.musicXml);
    if (notesWithFingerings.some((n) => n.finger !== null)) {
      updatedDoc.notes = notesWithFingerings;
      updatedDoc.fingeringVersion = "manual";
      manualFingeringsFound = true;
    }
  }

  const { document: currentDoc } = useAppStore.getState();
  if (currentDoc?.id === id) {
    const finalDoc = { ...updatedDoc, midiBuffer: bufferForDoc };
    useAppStore.setState((s) => ({
      document: finalDoc,
      settings: manualFingeringsFound ? { ...s.settings, showFingering: true } : s.settings,
    }));
    await syncEngine.loadDocument(finalDoc);
  }
}

/**
 * Write the sheet music of a song that has none. Its notes stay as they are:
 * they may have fingers and practice of your own.
 */
async function writeSheetFor(doc: MusicDocument, midi: ArrayBuffer): Promise<void> {
  useAppStore.setState({ sheetProblem: null });
  let musicXml: string | null = null;
  try {
    const { sheetOf } = await import("../utils/midiScore");
    musicXml = sheetOf(doc);
  } catch (err) {
    console.warn(err);
  }
  if (!musicXml) return fetchMusicXml(midi.slice(0), doc);
  const { document: current } = useAppStore.getState();
  if (current?.id === doc.id && current.version === doc.version)
    useAppStore.setState({ document: { ...current, musicXml } });
}

/** Have the server write a song's sheet music from its MIDI, when the app couldn't */
async function fetchMusicXml(buffer: ArrayBuffer, doc: MusicDocument): Promise<void> {
  useAppStore.setState({ sheetProblem: null });
  const blob = new Blob([buffer], { type: "audio/midi" });
  const form = new FormData();
  form.append("file", blob, "track.mid");

  const titleParam = encodeURIComponent(doc.title ?? "");
  try {
    const res = await askServer(`/api/transcribe/midi2musicxml?title=${titleParam}`, {
      method: "POST",
      body: form,
    });
    const { musicxml } = (await res.json()) as { musicxml: string };
    doc.musicXml = musicxml;
  } catch (err) {
    if (useAppStore.getState().document?.id === doc.id)
      useAppStore.setState({ sheetProblem: err instanceof Error ? err.message : String(err) });
    return;
  }

  // Notify sheet view that MusicXML is now available
  const { document: currentDoc } = useAppStore.getState();
  if (currentDoc?.id === doc.id && currentDoc.version === doc.version) {
    useAppStore.setState({ document: { ...doc } });
  }
}
