// First: the page's policy (index.html) refuses the code PixiJS would write for itself
import "pixi.js/unsafe-eval";
import * as PIXI from "pixi.js";
import { renderOnDemand } from "../../utils/renderOnDemand";
import { isBlackKey, midiToNoteName, midiToPitch } from "@bach-to-basics/shared";
import type { NoteEvent } from "@bach-to-basics/shared";
import type {
  NoteFilter,
  ColorTheme,
  CustomColors,
  NoteLabelMode,
  ImpactStyle,
  NoteStyle,
} from "../../store/settings";
import type { SustainRange } from "@bach-to-basics/shared";
import { isFlat } from "../../utils/noteSpelling";
import { pitchColorNum, type PitchPalette } from "../../utils/pitchColors";
import { ImpactEffects } from "./impactEffects";
import { drawWritten } from "./writtenNotes";
import { BeatLines, MeasureNumbers, PedalMarks, type Moment } from "./guides";
import { NoteBar, PEN_ROUNDER, makeGradient, noteColor } from "./noteBar";
import { ALL_KEYS, keyWindowAt, type KeyWindow } from "../../utils/keyWindow";

// ── Layout constants ──────────────────────────────────────────────────────────
const MIDI_MIN = 21;
const MIDI_MAX = 108;
const POOL_SIZE = 1200;
/** A bar this far below the keys (pixels) has left the stage */
const GONE = 60;
/** How long a note the pedal holds is shown at most (seconds) */
const SUSTAINED = 3;
/** A key of a take that matched nothing (the soft red of the legend) */
export const WRONG_KEY = 0xe08a8a;

function isWhite(midi: number) {
  return !isBlackKey(midi);
}

const whiteKeyIndex: number[] = new Array(MIDI_MAX + 1).fill(0);
let wi = 0;
for (let m = MIDI_MIN; m <= MIDI_MAX; m++) {
  whiteKeyIndex[m] = wi;
  if (isWhite(m)) wi++;
}

// ── Options & renderer ────────────────────────────────────────────────────────
export interface FallingNotesOptions {
  width: number;
  height: number;
  viewportSeconds: number;
  fallingNotesLabelMode?: NoteLabelMode;
  /** When true, append the assigned finger digit to each note bar's label */
  showFingering: boolean;
  showHandColors: boolean;
  /** The black keys called by their flat (see flatPitches) */
  flats: number;
  noteFilter: NoteFilter;
  colorTheme: ColorTheme;
  customColors?: CustomColors;
  /** Colour bars by pitch with this palette instead of by hand (null: off) */
  pitchPalette?: PitchPalette | null;
  showGrid?: boolean;
  showMeasureNums?: boolean;
  measureStarts?: number[];
  /** What a phone's camera takes of the left side, in pixels */
  leftInset?: number;
  /** Which visual effect plays when a note reaches the hit line */
  impactStyle?: ImpactStyle;
  /** Minimum pixel height for note bars - prevents staccato slivers */
  minNoteHeight?: number; // default 8
  /** Border radius for note bars (0 = sharp, 12 = pill) */
  noteCornerRadius?: number; // default 4
  /** Drawn with a pen, or plain bars */
  noteStyle?: NoteStyle;
  /** Draw horizontal beat/measure lines across the canvas */
  showBeatLines?: boolean;
  /** Pre-computed beat start times in seconds */
  beatStarts?: number[];
  /** Draw sustain pedal (CC64) regions as semi-transparent bands */
  showSustainPedal?: boolean;
  /** Sustain pedal on/off ranges in seconds */
  sustainRanges?: SustainRange[];
  /** Draw a colored outline stroke around note bars */
  showNoteOutline?: boolean;
  /** Show ghost indicators for notes that have ended while sustain pedal is held */
  showSustainedNotes?: boolean;
  /** True when the app is in dark mode - used to choose hit-line and beat-line colors */
  darkMode?: boolean;
}

/** What the bars are drawn with: when one changes, they're drawn again */
const DRAWN_ON_BARS = [
  "colorTheme",
  "customColors",
  "pitchPalette",
  "noteFilter",
  "showHandColors",
  "flats",
  "fallingNotesLabelMode",
  "darkMode",
  "noteStyle",
  "showNoteOutline",
] as const satisfies (keyof FallingNotesOptions)[];

export class FallingNotesRenderer {
  app: PIXI.Application;
  private _initialized = false;
  private opts: FallingNotesOptions;
  private pool: NoteBar[] = [];
  private active = new Map<string, NoteBar>();
  /** Rings around the notes chosen to be fixed */
  private chosenLayer!: PIXI.Graphics;
  private chosen: ReadonlySet<string> = new Set();
  private chosenColor = "#8360cc";

  private noteLayer!: PIXI.Container;
  /** While a take is listened to: what was written, as outlines over what was played */
  private writtenLayer!: PIXI.Graphics;
  private written: NoteEvent[] = [];
  private wrong: ReadonlySet<string> = new Set();

  private whiteW = 0;
  private blackW = 0;
  /** The part of the keyboard the canvas spans */
  private view: KeyWindow = ALL_KEYS;

  // Gradient cache: base color to FillGradient (safe to share; textureSpace:"local" adapts per shape)
  private gradientCache = new Map<number, PIXI.FillGradient>();

  private effects!: ImpactEffects;
  private gridLayer!: PIXI.Graphics;
  private measureNumbers!: MeasureNumbers;
  private beatLines!: BeatLines;
  private pedalMarks!: PedalMarks;
  /** Ghost indicators for notes that ended while sustain was held */
  private sustainedNoteLayer!: PIXI.Graphics;
  private sustainedNotes = new Map<
    string,
    { midi: number; baseColor: number; endSeconds: number }
  >();

  private destroyed = false;

  constructor(opts: FallingNotesOptions) {
    this.opts = opts;
    this.app = new PIXI.Application();
  }

  /** Keeps the canvas redrawing for a moment; it sleeps when nothing changes. */
  private wake: (forMs?: number) => void = () => {};

  async init(canvas: HTMLCanvasElement) {
    await this.app.init({
      canvas,
      width: this.opts.width,
      height: this.opts.height,
      // Fully transparent: the pane's CSS background shows through. The clear
      // colour must stay black. WebGL treats it as premultiplied, so any other
      // colour at alpha 0 gets ADDED to the page behind (a 0x050509 here made
      // the falling-notes area visibly lighter than the sheet, more so on iPad).
      backgroundColor: 0x000000,
      backgroundAlpha: 0,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
      // Keep framebuffer alive for screenshot tools (Playwright) in dev mode
      ...(import.meta.env.DEV ? { preserveDrawingBuffer: true } : {}),
    });
    if (this.destroyed) return this.app.destroy(false, { children: true });

    this.computeLayout();

    const noteLayer = new PIXI.Container();
    this.noteLayer = noteLayer;
    for (let i = 0; i < POOL_SIZE; i++) {
      const bar = new NoteBar();
      this.pool.push(bar);
      noteLayer.addChild(bar.container);
    }

    this.gridLayer = new PIXI.Graphics();
    this.drawGrid(this.gridLayer);
    this.gridLayer.visible = this.opts.showGrid ?? false;

    this.measureNumbers = new MeasureNumbers();
    this.beatLines = new BeatLines();
    this.pedalMarks = new PedalMarks();
    this.sustainedNoteLayer = new PIXI.Graphics();
    this.chosenLayer = new PIXI.Graphics();
    this.writtenLayer = new PIXI.Graphics();

    this.effects = new ImpactEffects((midi) => {
      const width = this.barWidth(midi);
      return { x: this.noteX(midi) + 1 + width / 2, width };
    });
    this.effects.darkMode = this.opts.darkMode !== false;

    this.app.stage.addChild(
      this.gridLayer,
      this.pedalMarks.line,
      this.pedalMarks.texts,
      this.beatLines.layer,
      this.effects.behind,
      noteLayer,
      this.writtenLayer,
      this.chosenLayer,
      this.sustainedNoteLayer,
      this.measureNumbers.layer,
      this.effects.front
    );
    this.placeLabels();
    this._initialized = true;
    // Redraw only while something changes (see renderOnDemand)
    this.wake = renderOnDemand(this.app);
    // By themselves, not with the song: they go on to their end when it stops
    this.app.ticker.add(() => {
      if (!this.effects.active) return;
      this.effects.lineY = this.opts.height;
      this.effects.frame(performance.now());
      this.wake(100);
    });
    this.wake();
  }

  private computeLayout() {
    this.whiteW = this.opts.width / this.view.span;
    this.blackW = this.whiteW * 0.6;
  }

  /** Line everything up with the keys in view at this moment */
  private followKeys(seconds: number) {
    const view = keyWindowAt(seconds);
    if (view.left === this.view.left && view.span === this.view.span) return;
    this.view = view;
    this.computeLayout();
    this.drawGrid(this.gridLayer);
    for (const bar of this.active.values())
      if (bar.note) bar.place(this.noteX(bar.note.midi) + 1, this.barWidth(bar.note.midi));
  }

  /** Where the notes meet the keys */
  private get hitY() {
    return this.opts.height - 4;
  }

  private get pxPerSec() {
    return this.opts.height / this.opts.viewportSeconds;
  }

  private barHeight(note: NoteEvent): number {
    const long = (note.endSeconds - note.startSeconds) * this.pxPerSec;
    return Math.max(this.opts.minNoteHeight ?? 8, long);
  }

  /** The top of a note's bar at a moment of the song */
  private barY(note: NoteEvent, barHeight: number, seconds: number): number {
    return this.hitY - barHeight - (note.startSeconds - seconds) * this.pxPerSec;
  }

  private barWidth(midi: number): number {
    return Math.max(5, (isWhite(midi) ? this.whiteW : this.blackW) - 2);
  }

  private drawGrid(g: PIXI.Graphics) {
    g.clear();

    // Faint vertical separator at every C (octave markers)
    // Neutral gray at low opacity - visible on both dark and light backgrounds
    for (let midi = MIDI_MIN; midi <= MIDI_MAX; midi++) {
      if (midi % 12 === 0 && isWhite(midi)) {
        const x = this.noteX(midi);
        g.rect(x, 0, 1, this.opts.height);
        g.fill({ color: 0x808090, alpha: 0.2 });
      }
    }
  }

  private noteX(midi: number): number {
    const { left } = this.view;
    if (isWhite(midi)) return (whiteKeyIndex[midi]! - left) * this.whiteW;
    return (whiteKeyIndex[midi - 1]! - left + 1) * this.whiteW - this.blackW / 2;
  }

  private getGradient(base: number): PIXI.FillGradient {
    let g = this.gradientCache.get(base);
    if (!g) {
      g = makeGradient(base);
      this.gradientCache.set(base, g);
    }
    return g;
  }

  private noteLabel(note: NoteEvent): string {
    const parts: string[] = [];
    const labelText = this.pitchLabelFor(note.midi);
    if (labelText) parts.push(labelText);
    if (this.opts.showFingering && note.finger) {
      // The colour shows the written hand: say so when the other one plays it
      const other = note.hand !== "unknown" && note.fingerHand;
      parts.push(`${other ? note.fingerHand![0]!.toUpperCase() : ""}${note.finger}`);
    }
    return parts.join(" ");
  }

  private pitchLabelFor(midi: number): string {
    const mode = this.opts.fallingNotesLabelMode ?? "none";
    if (mode === "none") return "";
    const white = isWhite(midi);
    if (mode === "c_only") {
      return midi % 12 === 0 ? midiToPitch(midi) : "";
    }
    if (mode === "white" && !white) return "";
    if (mode === "black" && white) return "";
    // "white", "black", "all": note name class only (no octave)
    return midiToNoteName(midi, isFlat(this.opts.flats, midi));
  }

  // Returns false if the note should be hidden by the current filter
  private passesFilter(note: NoteEvent): boolean {
    switch (this.opts.noteFilter) {
      case "white":
        return isWhite(note.midi);
      case "black":
        return isBlackKey(note.midi);
      case "c_only":
        return note.midi % 12 === 0;
      default:
        return true;
    }
  }

  /** Returns true if the sustain pedal is active at `currentSeconds`. */
  private isSustainActive(currentSeconds: number): boolean {
    const ranges = this.opts.sustainRanges;
    if (!ranges) return false;
    for (const r of ranges) {
      if (r.startSeconds > currentSeconds) break; // ranges are sorted
      if (currentSeconds <= r.endSeconds) return true;
    }
    return false;
  }

  // ── Public API ────────────────────────────────────────────────────────────

  addNote(note: NoteEvent, currentSeconds: number) {
    this.wake();
    if (!this._initialized) return;
    if (this.active.has(note.id)) return;
    if (!this.passesFilter(note)) return;

    // Not one that would leave the stage again on the next tick
    const barHeight = this.barHeight(note);
    const y = this.barY(note, barHeight, currentSeconds);
    if (y > this.hitY + GONE) return;

    const bar = this.pool.pop();
    if (!bar) return; // pool exhausted (> POOL_SIZE notes visible at once)

    const base = this.wrong.has(note.id)
      ? WRONG_KEY
      : this.opts.pitchPalette
        ? pitchColorNum(note.midi, this.opts.pitchPalette === "dark")
        : noteColor(note, this.opts.showHandColors, this.opts.colorTheme, this.opts.customColors);
    bar.configure(
      note,
      this.noteX(note.midi) + 1,
      this.barWidth(note.midi),
      y,
      barHeight,
      this.getGradient(base),
      base,
      this.noteLabel(note),
      this.opts.noteCornerRadius ?? 4,
      this.opts.showNoteOutline ?? false,
      this.opts.noteStyle ?? "pen",
      this.opts.darkMode !== false
    );
    this.active.set(note.id, bar);
  }

  /**
   * Draw a still frame at `currentSeconds` (stopped, paused, after a seek):
   * the notes in view, as they'll be when playback starts there. The notes
   * already at the keys don't flash; rearmImpacts() lets them flash on play.
   */
  showStill(notes: NoteEvent[], currentSeconds: number) {
    for (const note of notes) this.addNote(note, currentSeconds);
    for (const bar of this.active.values()) {
      if (bar.note && bar.note.startSeconds <= currentSeconds + 0.02) bar.impactFired = true;
    }
    this.tick(currentSeconds);
  }

  /** Playback starts at `currentSeconds`: the notes starting there flash again. */
  rearmImpacts(currentSeconds: number) {
    for (const bar of this.active.values()) {
      if (bar.note && bar.note.startSeconds >= currentSeconds - 0.02) bar.impactFired = false;
    }
  }

  /** Wait mode holds the song: the notes to play light up once they're played. */
  waitAt(currentSeconds: number) {
    if (!this._initialized) return;
    this.wake();
    for (const [id, bar] of this.active) {
      if (!bar.note || bar.note.startSeconds < currentSeconds - 0.08) continue;
      bar.impactFired = false;
      this.effects.takeBack(id);
    }
    this.effects.releaseAll(performance.now());
  }

  /** What was written, to go over the notes of a take, and which of those were wrong */
  setWritten(notes: NoteEvent[], wrong: ReadonlySet<string>) {
    this.written = notes;
    this.wrong = wrong;
    this.wake();
  }

  /** The notes of a take that isn't being heard stand back */
  setFaint(faint: boolean) {
    if (!this._initialized) return;
    this.noteLayer.alpha = faint ? 0.35 : 1;
    this.wake();
  }

  private drawWrittenNotes(seconds: number) {
    const g = this.writtenLayer;
    g.clear();
    for (const note of this.written) {
      if (note.startSeconds > seconds + this.opts.viewportSeconds) break; // in order
      if (note.endSeconds < seconds || !this.passesFilter(note)) continue;
      const h = this.barHeight(note);
      const box = { x: this.noteX(note.midi) + 1, y: this.barY(note, h, seconds) };
      drawWritten(g, { ...box, w: this.barWidth(note.midi), h }, this.opts.darkMode !== false);
    }
  }

  /** The notes to put a ring around, by id */
  setChosen(ids: ReadonlySet<string>, color: string) {
    if (this.destroyed) return; // the view closes before what's in it clears up
    this.chosen = ids;
    this.chosenColor = color;
    this.wake();
    if (this._initialized) this.drawChosen();
  }

  private drawChosen() {
    const g = this.chosenLayer;
    g.clear();
    if (!this.chosen.size) return;
    const radius = (this.opts.noteCornerRadius ?? 4) * PEN_ROUNDER + 4;
    for (const [id, bar] of this.active) {
      if (!this.chosen.has(id)) continue;
      const { x, y, w, h } = bar.box;
      g.roundRect(x - 4.5, y - 4.5, w + 9, h + 9, radius);
      g.stroke({ color: this.chosenColor, alpha: 0.25, width: 5 });
      g.roundRect(x - 3, y - 3, w + 6, h + 6, radius);
      g.stroke({ color: this.chosenColor, width: 2 });
    }
  }

  /** The note under a point, the nearest if it's just off one */
  noteAt(x: number, y: number): string | null {
    let best: string | null = null;
    let bestD = 8;
    for (const [id, bar] of this.active) {
      const b = bar.box;
      const dx = Math.max(b.x - x, 0, x - b.x - b.w);
      const dy = Math.max(b.y - y, 0, y - b.y - b.h);
      const d = Math.hypot(dx, dy);
      if (d >= bestD) continue;
      best = id;
      bestD = d;
    }
    return best;
  }

  /** The notes a box touches */
  notesIn(box: { x: number; y: number; w: number; h: number }): string[] {
    return [...this.active].flatMap(([id, { box: b }]) =>
      b.x < box.x + box.w && b.x + b.w > box.x && b.y < box.y + box.h && b.y + b.h > box.y ? id : []
    );
  }

  /** How many notes are on the stage. */
  get noteCount() {
    return this.active.size;
  }

  tick(currentSeconds: number) {
    this.wake();
    if (!this._initialized) return;
    this.followKeys(currentSeconds);
    this.effects.lineY = this.opts.height;
    const now = performance.now();
    const pedalDown = !!this.opts.showSustainedNotes && this.isSustainActive(currentSeconds);
    for (const [id, bar] of this.active) this.moveBar(id, bar, currentSeconds, now, pedalDown);
    this.drawWrittenNotes(currentSeconds);
    this.drawChosen();
    this.drawSustained(currentSeconds, pedalDown);
    this.drawGuides(currentSeconds);
  }

  /** Bring a bar to where it is now, with its effect at the keys; past them, it goes */
  private moveBar(id: string, bar: NoteBar, seconds: number, now: number, pedalDown: boolean) {
    const { note } = bar;
    if (!note) return;
    const { impactStyle = "off", height } = this.opts;
    const barHeight = this.barHeight(note);
    const y = this.barY(note, barHeight, seconds);
    bar.container.y = y;
    bar.updateLabelY(y, barHeight, height);

    if (!bar.impactFired && impactStyle !== "off" && y + barHeight >= this.hitY - 2) {
      bar.impactFired = true;
      this.effects.strike(id, note.midi, bar.baseColor, impactStyle, now);
    }
    if (bar.impactFired && seconds >= note.endSeconds) this.effects.release(id, now);

    if (y <= this.hitY + GONE) return;
    if (pedalDown && seconds - note.endSeconds < SUSTAINED)
      this.sustainedNotes.set(id, {
        midi: note.midi,
        baseColor: bar.baseColor,
        endSeconds: note.endSeconds,
      });
    bar.reset();
    this.pool.push(bar);
    this.active.delete(id);
  }

  /** A low box at the keys for each note that ended but sounds on with the pedal */
  private drawSustained(seconds: number, pedalDown: boolean) {
    const g = this.sustainedNoteLayer;
    g.clear();
    const boxHeight = 12;
    for (const [id, { midi, baseColor, endSeconds }] of this.sustainedNotes) {
      const since = seconds - endSeconds;
      if (!pedalDown || since >= SUSTAINED) {
        this.sustainedNotes.delete(id);
        continue;
      }
      const width = this.barWidth(midi);
      const r = Math.min(this.opts.noteCornerRadius ?? 4, width * 0.25);
      // Fades out over the last second
      const alpha = 0.32 * Math.min(1, SUSTAINED - since);
      g.roundRect(this.noteX(midi) + 1, this.hitY - boxHeight, width, boxHeight, r);
      g.fill({ color: baseColor, alpha });
    }
  }

  private drawGuides(seconds: number) {
    const { opts } = this;
    const moment: Moment = {
      seconds,
      hitY: this.hitY,
      pxPerSec: this.pxPerSec,
      width: opts.width,
      height: opts.height,
      viewportSeconds: opts.viewportSeconds,
    };
    const { measureStarts = [], beatStarts = [], sustainRanges = [] } = opts;
    this.measureNumbers.draw(opts.showMeasureNums ? measureStarts : [], moment);
    this.beatLines.draw(
      opts.showBeatLines ? beatStarts : [],
      measureStarts,
      opts.darkMode !== false,
      moment
    );
    this.pedalMarks.draw(opts.showSustainPedal ? sustainRanges : [], moment);
  }

  reset() {
    this.wake();
    for (const [, bar] of this.active) {
      bar.reset();
      this.pool.push(bar);
    }
    this.active.clear();
    this.effects?.releaseAll(performance.now());
    this.sustainedNotes.clear();
    this.sustainedNoteLayer?.clear();
    this.chosenLayer?.clear();
  }

  /**
   * Fade the stage from transparent to fully opaque over `durationMs`.
   * Call this when playback starts from a stopped state so the first notes
   * materialize gently rather than snapping into view.
   */
  fadeIn(durationMs = 420) {
    this.wake(durationMs + 200);
    if (!this._initialized) return;
    this.app.stage.alpha = 0;
    // Frames at 60 fps; clamp to at least 1 to avoid division by zero.
    const frames = Math.max(1, Math.round((durationMs / 1000) * 60));
    const step = 1 / frames;
    const onTick = () => {
      const next = Math.min(1, this.app.stage.alpha + step);
      this.app.stage.alpha = next;
      if (next >= 1) this.app.ticker.remove(onTick);
    };
    this.app.ticker.remove(onTick); // guard against double-call
    this.app.ticker.add(onTick);
  }

  setOptions(opts: Partial<FallingNotesOptions>) {
    this.wake();
    // Only for a value that really changed: callers pass all the options every time
    const changed = (key: keyof FallingNotesOptions) => key in opts && opts[key] !== this.opts[key];
    const needsReset = DRAWN_ON_BARS.some(changed);

    // Fingering toggle is cheaper - re-label active bars in place rather than
    // resetting (which would briefly clear all bars from the screen).
    const fingeringChanged = changed("showFingering");
    const styleChanged = changed("impactStyle");
    Object.assign(this.opts, opts);
    if (!this._initialized) return;
    if (styleChanged) this.effects.clear();
    this.effects.darkMode = this.opts.darkMode !== false;

    if (needsReset) {
      for (const g of this.gradientCache.values()) g.destroy();
      this.gradientCache.clear();
      this.reset();
    } else if (fingeringChanged) {
      for (const [, bar] of this.active) {
        if (bar.note) bar.relabel(this.noteLabel(bar.note));
      }
    }
    if ("showGrid" in opts) this.gridLayer.visible = !!opts.showGrid;
    if ("showBeatLines" in opts && !opts.showBeatLines) this.beatLines.clear();
    if ("showSustainPedal" in opts && !opts.showSustainPedal) this.pedalMarks.clear();
    // Turning off sustained notes: discard ghost state and clear the layer
    if ("showSustainedNotes" in opts && !opts.showSustainedNotes) {
      this.sustainedNotes.clear();
      this.sustainedNoteLayer?.clear();
    }
  }

  /** The bar and pedal labels, out from under a phone's camera */
  private placeLabels() {
    const x = Math.max(0, (this.opts.leftInset ?? 0) - 10); // (theirs is 10 already)
    this.measureNumbers.layer.x = x;
    this.pedalMarks.texts.x = x;
  }

  resize(width: number, height: number, leftInset = 0) {
    this.opts.leftInset = leftInset;
    this.wake();
    if (!this._initialized) return;
    this.opts.width = width;
    this.opts.height = height;
    this.app.renderer.resize(width, height);
    this.placeLabels();
    this.computeLayout();
    this.drawGrid(this.gridLayer);
    this.reset();
    this.effects.clear();
  }

  destroy() {
    this.destroyed = true; // still starting: init() clears up when it's done
    if (!this._initialized) return;
    for (const g of this.gradientCache.values()) g.destroy();
    this.gradientCache.clear();
    this.effects.destroy();
    this.app.destroy(false, { children: true });
  }
}
