// ─── Core music data model ────────────────────────────────────────────────────
// All views (SheetMusic, PianoKeyboard, FallingNotes) are driven by these types.
// NoteEvent arrays are computed ONCE at import time and never mutated during playback.

export type Hand = "left" | "right" | "unknown";
export type Finger = 1 | 2 | 3 | 4 | 5;
export type SourceType = "midi" | "musicxml" | "guitarpro" | "mp3" | "youtube";
export type FingeringVersion = "auto" | "manual" | "none";
export type PlaybackStatus = "stopped" | "playing" | "paused" | "waiting";

export interface NoteEvent {
  id: string;
  /** MIDI note number 0-127 */
  midi: number;
  /** Human-readable pitch e.g. "C4", "F#5" */
  pitch: string;
  startTick: number;
  durationTick: number;
  /** Wall-clock start time at tempo multiplier 1.0 (seconds) */
  startSeconds: number;
  /** Wall-clock end time at tempo multiplier 1.0 (seconds) */
  endSeconds: number;
  hand: Hand;
  finger: Finger | null;
  /** The hand `finger` belongs to, where a generated one isn't for the hand above */
  fingerHand?: "left" | "right";
  /** MIDI velocity 0-127 */
  velocity: number;
  channel: number;
}

/** A note of an ornament: seconds from the start of the written one, at normal speed */
export interface OrnamentNote {
  midi: number;
  at: number;
}

/** A note as it's played, with the notes of its trill, mordent or turn */
export interface PlayedNote extends NoteEvent {
  ornament?: OrnamentNote[];
}

export interface TempoEvent {
  tick: number;
  bpm: number;
}

export interface TimeSignatureEvent {
  tick: number;
  numerator: number;
  denominator: number;
}

export interface KeySignature {
  /** Root note name: "C" | "G" | "D" | "A" | "E" | "B" | "F#" | "C#" | "F" | "Bb" | "Eb" | "Ab" | "Db" | "Gb" | "Cb" */
  key: string;
  scale: "major" | "minor";
}

export interface SustainRange {
  startSeconds: number;
  endSeconds: number;
}

/** The fingers a song had before the user edited any by hand. */
export interface FingerSnapshot {
  version: FingeringVersion;
  /** noteId -> finger, only for notes that had one */
  fingers: Record<string, Finger>;
}

export type InkTool = "pen" | "highlighter";
export type InkColor = "ink" | "red" | "blue" | "green" | "yellow" | "pink";

/**
 * One hand-drawn stroke on the sheet music. It is anchored to a bar, so it
 * follows that bar when the score is laid out again (another view, zoom,
 * window size).
 */
export interface InkStroke {
  id: string;
  tool: InkTool;
  color: InkColor;
  /** Bar index (0-based) the stroke is anchored to */
  bar: number;
  /** Width as a fraction of the bar's height */
  size: number;
  /** Flat [x, y, pressure, ...]: x and y as fractions of the bar's box,
   * measured from its top-left corner (may fall outside 0-1) */
  points: number[];
}

/** Ready-made music symbols that can be stamped on the score */
export type InkStampKind =
  | "pp"
  | "p"
  | "mp"
  | "mf"
  | "f"
  | "ff"
  | "sfz"
  | "fp"
  | "cresc"
  | "dim"
  | "accent"
  | "staccato"
  | "tenuto"
  | "marcato"
  | "fermata"
  | "breath"
  | "caesura"
  | "ped"
  | "pedUp"
  | "finger1"
  | "finger2"
  | "finger3"
  | "finger4"
  | "finger5";

/** A music symbol placed on the sheet music, anchored to a bar like a stroke */
export interface InkStamp {
  id: string;
  tool: "stamp";
  stamp: InkStampKind;
  color: InkColor;
  /** Bar index (0-based) the stamp is anchored to */
  bar: number;
  /** Centre of the symbol, as fractions of the bar's box (may fall outside 0-1) */
  x: number;
  y: number;
  /** Font size as a fraction of the bar's height */
  size: number;
}

export type InkShapeKind = "line" | "arrow" | "ellipse" | "rect";

/**
 * A line, arrow, ellipse or rectangle on the sheet music, anchored to the bar
 * it was started in. For an ellipse or rectangle the two points are opposite
 * corners of its box; for a line or arrow, its ends (the arrow points at x2, y2).
 */
export interface InkShape {
  id: string;
  tool: "shape";
  shape: InkShapeKind;
  color: InkColor;
  bar: number;
  /** Fractions of the bar's box (may fall outside 0-1) */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Line width as a fraction of the bar's height */
  size: number;
}

/** A short text note on the sheet music, anchored to a bar */
export interface InkText {
  id: string;
  tool: "text";
  text: string;
  color: InkColor;
  bar: number;
  /** Left edge and vertical centre of the text, as fractions of the bar's box */
  x: number;
  y: number;
  /** Font size as a fraction of the bar's height */
  size: number;
}

/** Anything drawn or placed on the sheet music */
export type InkMark = InkStroke | InkStamp | InkShape | InkText;

export interface MusicDocument {
  id: string;
  title: string;
  sourceType: SourceType;
  /** MusicXML string - drives AlphaTab sheet music view */
  musicXml: string | null;
  /** Raw .mxl bytes (ZIP-compressed MusicXML) - present only for direct .mxl imports */
  mxlBuffer?: ArrayBuffer;
  /** Raw MIDI binary - drives Tone.js playback */
  midiBuffer: ArrayBuffer | null;
  /** Flat sorted array of all note events, pre-computed at import time */
  notes: NoteEvent[];
  tempoMap: TempoEvent[];
  timeSignatures: TimeSignatureEvent[];
  /** Total duration in seconds at tempo multiplier 1.0 */
  totalDuration: number;
  /** Ticks per quarter note (PPQ) */
  ppq: number;
  /** Key signature - null if not present in the source file */
  keySignature: KeySignature | null;
  /** YouTube video ID if source is YouTube */
  youtubeId: string | null;
  /** User-adjustable sync offset for YouTube (seconds) */
  youtubeSyncOffset: number;
  fingeringVersion: FingeringVersion;
  /** Taken on the first hand edit, so edits can be reverted. Absent = no edits
   * since the fingers last came from the score or from Generate. */
  fingerSnapshot?: FingerSnapshot;
  /** Taken on the first note fixed on the sheet: the score as it was imported.
   * Absent = no notes fixed. */
  scoreSnapshot?: ScoreSnapshot;
  /** Hand-drawn strokes and stamped symbols on the sheet music */
  annotations?: InkMark[];
  /** Sustain pedal (CC64) on/off ranges, pre-converted to seconds */
  sustainRanges?: SustainRange[];
  /** The photo or PDF the sheet music was read from, to check it against */
  original?: OriginalSource;
  /** Which version of the piece is open: what's above is its own. Absent: the original */
  version?: Exclude<SongVersion, "original">;
  /** The other versions made so far, the original among them, to go back to */
  versions?: Partial<Record<SongVersion, VersionPart>>;
}

export type SongVersion = "original" | "medium" | "easy";

/** What each version of a piece has of its own */
export type VersionPart = Pick<
  MusicDocument,
  | "musicXml"
  | "mxlBuffer"
  | "midiBuffer"
  | "notes"
  | "fingeringVersion"
  | "fingerSnapshot"
  | "scoreSnapshot"
  | "annotations"
> & {
  /** What the original was like when this was made from it: once that's fixed, it's made again */
  madeFrom?: string;
};

/** A score and its playback, to go back to */
export interface ScoreSnapshot {
  musicXml: string;
  notes: NoteEvent[];
  totalDuration: number;
  /** These change with the time and key signatures (not kept by the first fixes) */
  tempoMap?: TempoEvent[];
  timeSignatures?: TimeSignatureEvent[];
  keySignature?: KeySignature | null;
}

/** A photo (after cropping) or PDF, as it was sent to be read */
export interface OriginalSource {
  name: string;
  /** MIME type: image/jpeg, image/png, application/pdf, ... */
  type: string;
  data: ArrayBuffer;
}

export interface PlaybackState {
  status: PlaybackStatus;
  /** Current position in seconds (scaled by tempo multiplier) */
  currentSeconds: number;
  /** Tempo multiplier: 0.25 = 25%, 1.0 = 100%, 2.0 = 200% */
  tempoMultiplier: number;
  /** Loop start in seconds (tempo-scaled), null = no loop */
  loopStart: number | null;
  /** Loop end in seconds (tempo-scaled), null = no loop */
  loopEnd: number | null;
  /** Which hands are active for playback and wait-mode evaluation */
  activeHands: Set<Hand>;
  /** When true, transport pauses until user plays the expected note */
  waitMode: boolean;
}

// ─── Utility: key signature to display label ─────────────────────────────────
export function keySignatureToLabel(ks: KeySignature): string {
  return `${ks.key} ${ks.scale}`;
}

// ─── Utility: MIDI ticks to seconds using a tempo map ────────────────────────
function tickToSeconds(tick: number, tempoMap: TempoEvent[], ppq: number): number {
  let sec = 0;
  let prevTick = 0;
  for (let i = 0; i < tempoMap.length; i++) {
    const ev = tempoMap[i];
    if (ev.tick > tick) break;
    const next = tempoMap[i + 1];
    const endTick = next && next.tick <= tick ? next.tick : tick;
    sec += (endTick - prevTick) * (60 / (ev.bpm * ppq));
    prevTick = endTick;
    if (!next || next.tick > tick) break;
  }
  return sec;
}

// ─── Utility: compute measure start times in seconds ─────────────────────────
export function computeMeasureSeconds(
  timeSignatures: TimeSignatureEvent[],
  tempoMap: TempoEvent[],
  ppq: number,
  totalDuration: number
): number[] {
  if (!timeSignatures.length || !tempoMap.length) return [];

  const measures: number[] = [];
  let measureTick = 0;
  let tsIdx = 0;

  while (true) {
    // Advance to the right time signature segment
    while (tsIdx + 1 < timeSignatures.length && timeSignatures[tsIdx + 1].tick <= measureTick) {
      tsIdx++;
    }
    const ts = timeSignatures[tsIdx];
    const ticksPerMeasure = Math.round((ppq * 4 * ts.numerator) / ts.denominator);
    const sec = tickToSeconds(measureTick, tempoMap, ppq);
    if (sec > totalDuration + 1) break;
    measures.push(sec);
    // A time signature always starts a bar: the one before may be an upbeat
    measureTick = Math.min(
      measureTick + ticksPerMeasure,
      timeSignatures[tsIdx + 1]?.tick ?? Infinity
    );
    if (measures.length > 2000) break; // safety cap
  }

  return measures;
}

// ─── Utility: compute every beat start time in seconds ───────────────────────
export function computeBeatSeconds(
  timeSignatures: TimeSignatureEvent[],
  tempoMap: TempoEvent[],
  ppq: number,
  totalDuration: number
): number[] {
  if (!timeSignatures.length || !tempoMap.length) return [];

  const beats: number[] = [];
  let beatTick = 0;
  let tsIdx = 0;

  while (true) {
    while (tsIdx + 1 < timeSignatures.length && timeSignatures[tsIdx + 1].tick <= beatTick) {
      tsIdx++;
    }
    const ts = timeSignatures[tsIdx];
    // One beat = one denominator unit relative to the quarter note
    const ticksPerBeat = Math.round((ppq * 4) / ts.denominator);
    const sec = tickToSeconds(beatTick, tempoMap, ppq);
    if (sec > totalDuration + 1) break;
    beats.push(sec);
    beatTick = Math.min(beatTick + ticksPerBeat, timeSignatures[tsIdx + 1]?.tick ?? Infinity);
    if (beats.length > 20000) break; // safety cap
  }

  return beats;
}

// ─── Utility: scale stored seconds by tempo multiplier ───────────────────────
export function scaleTime(storedSeconds: number, tempoMultiplier: number): number {
  return storedSeconds / tempoMultiplier;
}

// ─── Utility: MIDI note number to pitch string ────────────────────────────────
const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];

export function midiToPitch(midi: number, useFlats = false): string {
  const names = useFlats ? FLAT_NAMES : SHARP_NAMES;
  const octave = Math.floor(midi / 12) - 1;
  return `${names[midi % 12]}${octave}`;
}

export function midiToNoteName(midi: number, useFlats = false): string {
  const names = useFlats ? FLAT_NAMES : SHARP_NAMES;
  return names[midi % 12];
}

export function isBlackKey(midi: number): boolean {
  const mod = midi % 12;
  return [1, 3, 6, 8, 10].includes(mod);
}
