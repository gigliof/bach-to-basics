/** The app's settings: what there is to choose, and how it starts */
import type { SheetTurn } from "../utils/sheetPages";
import type { PianoTheme } from "../components/PianoKeyboard/keyLooks";
import type { MusicDocument, InkColor, InkShapeKind, InkStampKind } from "@bach-to-basics/shared";
import { type InstrumentId } from "../engine/AudioEngine";
import type { PitchColorMode } from "../utils/pitchColors";
import { isExerciseId } from "../utils/exerciseId";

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
  /** The connected MIDI piano plays the app's notes, with its own sound */
  soundOnPiano: boolean;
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
/** localStorage key for persisting the user's theme choice across reloads. */
export const THEME_STORAGE_KEY = "b2b-theme";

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
export function knownLayout(settings: AppSettings): AppSettings {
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
  impactStyle: "off",
  sheetMusicWhiteBackground: false,
  // ── MIDIano-inspired additions ────────────────────────────────────────────
  scrollToSeek: false,
  minNoteHeight: 8,
  noteCornerRadius: 4,
  showBeatLines: true,
  showSustainPedal: false,
  handVolume: { left: 1, right: 1 },
  // ── "Consider later" additions ────────────────────────────────────────────
  instrument: "grand",
  soundOnPiano: false,
  waitForHand: "both",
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
