import { UI_FONT, UI_FONT_SCALE } from "../../utils/uiFont";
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
} from "../../store/useAppStore";
import { COLOR_PRESET_VALUES } from "../../store/useAppStore";
import type { SustainRange } from "@bach-to-basics/shared";
import { hexToNum, mixColor } from "../../utils/colorUtils";
import { textColorOn } from "../../utils/sheetNoteLabels";
import { isFlat } from "../../utils/noteSpelling";
import { pitchColorNum, type PitchPalette } from "../../utils/pitchColors";
import { ImpactEffects } from "./impactEffects";
import { penOutline, penSeed } from "./penNote";
import { ALL_KEYS, keyWindowAt, type KeyWindow } from "../../utils/keyWindow";

/** The note names on the bars: read at a glance, so larger, and not thickened */
const NOTE_LABEL_SCALE = UI_FONT_SCALE * 1.2;

// ── Layout constants ──────────────────────────────────────────────────────────
const MIDI_MIN = 21;
const MIDI_MAX = 108;
const POOL_SIZE = 1200;

function isWhite(midi: number) {
  return !isBlackKey(midi);
}

const whiteKeyIndex: number[] = new Array(MIDI_MAX + 1).fill(0);
let wi = 0;
for (let m = MIDI_MIN; m <= MIDI_MAX; m++) {
  whiteKeyIndex[m] = wi;
  if (isWhite(m)) wi++;
}

// ── Theme palette ─────────────────────────────────────────────────────────────
// Each theme has: left hand, right hand, unknown, and black-key variant (slightly deeper)
interface ThemePalette {
  left: number;
  right: number;
  unknown: number;
  leftBlack: number;
  rightBlack: number;
  unknownBlack: number;
}

/** The same colours as the keys; a black key's notes are a shade deeper */
function paletteFrom(c: CustomColors): ThemePalette {
  const deeper = (color: number) => mixColor(color, 0x000000, 0.14);
  const left = hexToNum(c.leftHand);
  const right = hexToNum(c.rightHand);
  const unknown = hexToNum(c.unknown);
  return {
    left,
    right,
    unknown,
    leftBlack: deeper(left),
    rightBlack: deeper(right),
    unknownBlack: deeper(unknown),
  };
}

function noteColor(
  note: NoteEvent,
  showHandColors: boolean,
  theme: ColorTheme,
  customColors?: CustomColors
): number {
  const pal = paletteFrom(
    theme === "custom" ? (customColors ?? COLOR_PRESET_VALUES.cascade) : COLOR_PRESET_VALUES[theme]
  );
  const black = isBlackKey(note.midi);
  if (!showHandColors || note.hand === "unknown") {
    return black ? pal.unknownBlack : pal.unknown;
  }
  if (note.hand === "left") return black ? pal.leftBlack : pal.left;
  if (note.hand === "right") return black ? pal.rightBlack : pal.right;
  return black ? pal.unknownBlack : pal.unknown;
}

// ── Gradient helpers ──────────────────────────────────────────────────────────
function makeGradient(base: number): PIXI.FillGradient {
  return new PIXI.FillGradient({
    type: "linear",
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    textureSpace: "local",
    colorStops: [
      { offset: 0, color: mixColor(base, 0xffffff, 0.4) }, // light top - always colored, never pure white
      { offset: 0.22, color: mixColor(base, 0xffffff, 0.16) }, // slightly light
      { offset: 0.62, color: base }, // solid base
      { offset: 1, color: mixColor(base, 0x000000, 0.14) }, // deeper bottom
    ],
  });
}

/**
 * The pen line: near black on a light background. In the dark that would vanish,
 * so there it's a lighter tint of the note's own colour, whatever the theme.
 */
const PEN_INK = 0x23202b;
const penInk = (noteColour: number, dark: boolean) =>
  dark ? mixColor(noteColour, 0xffffff, 0.6) : PEN_INK;
/** The pen's corners are rounder than a plain bar's for the same setting */
const PEN_ROUNDER = 1.75;

// ── NoteBar ───────────────────────────────────────────────────────────────────
class NoteBar {
  container: PIXI.Container;
  private bg: PIXI.Graphics;
  private label: PIXI.Text;
  /** Whether this bar's label should be shown at all (text non-empty AND bar big enough). */
  private labelWanted = false;
  /** Cached at configure() time so relabel() can recompute labelWanted without re-rendering the bar. */
  private barWidth = 0;
  private barHeight = 0;
  note: NoteEvent | null = null;
  active = false;
  impactFired = false;
  baseColor = 0;

  constructor() {
    this.container = new PIXI.Container();
    this.bg = new PIXI.Graphics();
    this.label = new PIXI.Text({
      text: "",
      style: {
        fontSize: 10 * NOTE_LABEL_SCALE,
        fill: 0xffffff,
        fontFamily: UI_FONT,
        fontWeight: "400",
      },
    });
    this.label.anchor.set(0.5, 0.5);
    this.container.addChild(this.bg, this.label);
    this.container.visible = false;
  }

  configure(
    note: NoteEvent,
    x: number,
    barWidth: number,
    startY: number,
    barHeight: number,
    gradient: PIXI.FillGradient,
    baseColor: number,
    labelText: string,
    cornerRadius: number,
    showOutline: boolean,
    noteStyle: NoteStyle,
    dark: boolean
  ) {
    this.note = note;
    this.active = true;
    this.impactFired = false;
    this.baseColor = baseColor;
    this.barWidth = barWidth;
    this.barHeight = barHeight;
    this.container.visible = true;
    this.container.x = x;
    this.container.y = startY;
    this.container.scale.x = 1;
    this.label.scale.x = 1;

    this.bg.clear();
    if (noteStyle === "pen")
      this.drawPen(note.id, barWidth, barHeight, cornerRadius, baseColor, penInk(baseColor, dark));
    else this.drawClean(barWidth, barHeight, cornerRadius, gradient, baseColor, showOutline);

    // Label - position updated each tick for tall notes via updateLabelY()
    // Scale font to fit the bar: tiny bars (≤ 8 px tall or black-key narrow)
    // use size 6-7 so the text doesn't dwarf the note; normal bars use 10.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (this.label.style as any).fontSize =
      (barHeight <= 8 ? 6 : barWidth <= (labelText.length > 1 ? 15 : 11) ? 7 : 10) *
      NOTE_LABEL_SCALE;
    this.label.style.fill = textColorOn(`#${baseColor.toString(16).padStart(6, "0")}`);
    this.label.text = labelText;
    this.label.x = barWidth / 2;
    this.label.y = barHeight / 2;
    // Show labels whenever the bar is tall enough to hold the text (≥ 6 px)
    // and wide enough to be legible (≥ 7 px).  The 6 px threshold means even
    // the minimum-height (minNoteHeight=8) bars get a label; at tiny sizes the
    // font is already scaled down to 6-7 px so overflow is imperceptible.
    this.labelWanted = labelText.length > 0 && barHeight > 6 && barWidth > 7;
    this.label.visible = this.labelWanted;
  }

  private drawClean(
    barWidth: number,
    barHeight: number,
    cornerRadius: number,
    gradient: PIXI.FillGradient,
    baseColor: number,
    showOutline: boolean
  ) {
    const r = Math.min(cornerRadius, barWidth * 0.25);
    // Gradient fill (mixColor-based stops, always colored, never pure white)
    this.bg.roundRect(0, 0, barWidth, barHeight, r);
    this.bg.fill(gradient);

    // Subtle white highlight strip at the very top
    if (barHeight > 10) {
      const hlH = Math.min(barHeight * 0.18, 7);
      this.bg.roundRect(1, 1, barWidth - 2, hlH, r * 0.6);
      this.bg.fill({ color: 0xffffff, alpha: 0.2 });
    }

    // Border - a deeper shade by default; colored outline when enabled
    this.bg.roundRect(0, 0, barWidth, barHeight, r);
    if (showOutline) {
      this.bg.stroke({ width: 1.5, color: baseColor, alpha: 0.55 });
    } else {
      this.bg.stroke({ width: 1, color: mixColor(baseColor, 0x000000, 0.3), alpha: 0.45 });
    }
  }

  /** The line's shape is the note's own, and it falls with it unchanged */
  private drawPen(
    id: string,
    barWidth: number,
    barHeight: number,
    cornerRadius: number,
    baseColor: number,
    ink: number
  ) {
    const r = Math.min(cornerRadius * PEN_ROUNDER, barWidth * 0.33);
    const { outer, inner } = penOutline(barWidth, barHeight, r, penSeed(id));
    this.bg.poly(outer).fill(ink);
    this.bg.poly(inner).fill(baseColor);
  }

  /** Update just the label text on an already-configured bar. Cheap: no re-rendering of bg. */
  relabel(labelText: string) {
    this.label.text = labelText;
    this.labelWanted = labelText.length > 0 && this.barHeight > 6 && this.barWidth > 7;
    this.label.visible = this.labelWanted;
  }

  /** Follow the keys as they move and come closer (see keyWindow) */
  place(x: number, barWidth: number) {
    this.container.x = x;
    const scale = barWidth / this.barWidth;
    if (this.container.scale.x === scale) return;
    this.container.scale.x = scale;
    this.label.scale.x = 1 / scale;
  }

  /** Where it is on the stage */
  get box() {
    const { x, y, scale } = this.container;
    return { x, y, w: this.barWidth * scale.x, h: this.barHeight };
  }

  /** Keep label clamped within the visible portion of the bar (for very tall notes). */
  updateLabelY(containerY: number, barHeight: number, viewportHeight: number) {
    if (!this.labelWanted) {
      this.label.visible = false;
      return;
    }
    // Visible slice of the bar in local coords
    const localTop = Math.max(0, -containerY);
    const localBottom = Math.min(barHeight, viewportHeight - containerY);
    if (localBottom <= localTop) {
      this.label.visible = false;
      return;
    }
    this.label.visible = true;
    const midLocal = (localTop + localBottom) / 2;
    // Only reposition if the natural center is outside the visible slice
    const natural = barHeight / 2;
    this.label.y = natural >= localTop && natural <= localBottom ? natural : midLocal;
  }

  reset() {
    this.note = null;
    this.active = false;
    this.impactFired = false;
    this.baseColor = 0;
    this.labelWanted = false;
    this.label.visible = false;
    this.container.visible = false;
  }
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
  private hitLine: PIXI.Graphics;
  private ghostBar: PIXI.Graphics;

  private whiteW = 0;
  private blackW = 0;
  /** The part of the keyboard the canvas spans */
  private view: KeyWindow = ALL_KEYS;

  // Gradient cache: base color to FillGradient (safe to share; textureSpace:"local" adapts per shape)
  private gradientCache = new Map<number, PIXI.FillGradient>();

  private effects!: ImpactEffects;
  private measureLayer!: PIXI.Container;
  private gridLayer!: PIXI.Graphics;
  private beatLayer!: PIXI.Graphics;
  private sustainLineLayer!: PIXI.Graphics; // thin connecting line
  private sustainTextLayer!: PIXI.Container; // "Ped" / "✱" text pool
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
    this.hitLine = new PIXI.Graphics();
    this.ghostBar = new PIXI.Graphics();
    this.ghostBar.visible = false;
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
    for (let i = 0; i < POOL_SIZE; i++) {
      const bar = new NoteBar();
      this.pool.push(bar);
      noteLayer.addChild(bar.container);
    }

    this.drawHitLine();
    this.gridLayer = new PIXI.Graphics();
    this.drawGrid(this.gridLayer);
    this.gridLayer.visible = this.opts.showGrid ?? false;

    this.sustainLineLayer = new PIXI.Graphics();
    this.sustainTextLayer = new PIXI.Container();
    // Pool of 80 text objects (up to 40 Ped + 40 ✱ markers visible at once)
    for (let i = 0; i < 80; i++) {
      const t = new PIXI.Text({
        text: "",
        style: {
          fontSize: 11 * UI_FONT_SCALE,
          fill: 0xa855f7,
          fontFamily: UI_FONT,
          fontStyle: "italic",
          fontWeight: "700",
        },
      });
      t.x = 10;
      t.visible = false;
      this.sustainTextLayer.addChild(t);
    }

    this.beatLayer = new PIXI.Graphics();
    this.sustainedNoteLayer = new PIXI.Graphics();
    this.chosenLayer = new PIXI.Graphics();

    this.effects = new ImpactEffects((midi) => {
      const width = this.barWidth(midi);
      return { x: this.noteX(midi) + 1 + width / 2, width };
    });
    this.effects.darkMode = this.opts.darkMode !== false;

    this.measureLayer = new PIXI.Container();
    for (let i = 0; i < 60; i++) {
      const t = new PIXI.Text({
        text: "",
        style: {
          fontSize: 11 * UI_FONT_SCALE,
          fill: 0x8896b8,
          fontFamily: UI_FONT,
          fontWeight: "600",
        },
      });
      t.x = 10; // the header's gutter
      t.visible = false;
      this.measureLayer.addChild(t);
    }

    this.app.stage.addChild(
      this.gridLayer,
      this.sustainLineLayer,
      this.sustainTextLayer,
      this.beatLayer,
      this.effects.behind,
      noteLayer,
      this.chosenLayer,
      this.sustainedNoteLayer,
      this.measureLayer,
      this.effects.front,
      this.hitLine,
      this.ghostBar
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

  private barWidth(midi: number): number {
    return Math.max(5, (isWhite(midi) ? this.whiteW : this.blackW) - 2);
  }

  private drawHitLine() {
    // Hit line intentionally left invisible - the CSS border between the notes
    // canvas and the piano keyboard already provides a clean visual separator.
    this.hitLine.clear();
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
    if (isWhite(midi)) return (whiteKeyIndex[midi] - left) * this.whiteW;
    return (whiteKeyIndex[midi - 1] - left + 1) * this.whiteW - this.blackW / 2;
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
      parts.push(`${other ? note.fingerHand![0].toUpperCase() : ""}${note.finger}`);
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

    // Skip notes whose bottom edge has already scrolled 60 px below the hit line -
    // they would be recycled on the very next tick anyway, so don't waste a pool slot.
    // Threshold mirrors the recycle condition in tick(): bar.container.y > hitY + 60.
    //   barBottomPastHit = (currentSeconds - note.startSeconds) * pxPerSec - barHeight
    //   recycle if barBottomPastHit > 60
    {
      const pxPerSec = this.opts.height / this.opts.viewportSeconds;
      const minH = this.opts.minNoteHeight ?? 8;
      const barHeight = Math.max(minH, (note.endSeconds - note.startSeconds) * pxPerSec);
      const timePastHit = currentSeconds - note.startSeconds; // positive = note already started
      if (timePastHit * pxPerSec - barHeight > 60) return;
    }

    const bar = this.pool.pop();
    if (!bar) return; // pool exhausted (> POOL_SIZE notes visible at once)

    const { viewportSeconds, height } = this.opts;
    const barWidth = this.barWidth(note.midi);
    const x = this.noteX(note.midi) + 1;

    const pxPerSec = height / viewportSeconds;
    const minH = this.opts.minNoteHeight ?? 8;
    const barHeight = Math.max(minH, (note.endSeconds - note.startSeconds) * pxPerSec);
    const timeUntilHit = note.startSeconds - currentSeconds;
    const startY = height - 4 - barHeight - timeUntilHit * pxPerSec;

    const base = this.opts.pitchPalette
      ? pitchColorNum(note.midi, this.opts.pitchPalette === "dark")
      : noteColor(note, this.opts.showHandColors, this.opts.colorTheme, this.opts.customColors);
    bar.configure(
      note,
      x,
      barWidth,
      startY,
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
    const { height, viewportSeconds } = this.opts;
    const pxPerSec = height / viewportSeconds;
    const hitY = height - 4;

    const minH = this.opts.minNoteHeight ?? 8;
    const cornerRadius = this.opts.noteCornerRadius ?? 4;
    const impactStyle = this.opts.impactStyle ?? "off";
    const now = performance.now();
    this.effects.lineY = height;
    const doSustained = this.opts.showSustainedNotes ?? false;
    const sustainActive = doSustained && this.isSustainActive(currentSeconds);

    for (const [id, bar] of this.active) {
      if (!bar.note) continue;
      const barHeight = Math.max(minH, (bar.note.endSeconds - bar.note.startSeconds) * pxPerSec);
      const timeUntilHit = bar.note.startSeconds - currentSeconds;
      bar.container.y = hitY - barHeight - timeUntilHit * pxPerSec;
      bar.updateLabelY(bar.container.y, barHeight, height);

      // ── Impact effect ───────────────────────────────────────────────────────
      if (!bar.impactFired && impactStyle !== "off") {
        if (bar.container.y + barHeight >= hitY - 2) {
          bar.impactFired = true;
          this.effects.strike(id, bar.note.midi, bar.baseColor, impactStyle, now);
        }
      }
      if (bar.impactFired && currentSeconds >= bar.note.endSeconds) this.effects.release(id, now);

      // ── Recycle ─────────────────────────────────────────────────────────────
      if (bar.container.y > hitY + 60) {
        // Transition into sustained-ghost tracking before recycling bar
        if (doSustained && sustainActive) {
          const timeAfterEnd = currentSeconds - bar.note.endSeconds;
          if (timeAfterEnd < 3.0) {
            this.sustainedNotes.set(id, {
              midi: bar.note.midi,
              baseColor: bar.baseColor,
              endSeconds: bar.note.endSeconds,
            });
          }
        }
        bar.reset();
        this.pool.push(bar);
        this.active.delete(id);
      }
    }

    this.drawChosen();

    // ── Sustained-note ghost indicators ──────────────────────────────────────
    this.sustainedNoteLayer.clear();
    if (doSustained && this.sustainedNotes.size > 0) {
      const sustainStillActive = this.isSustainActive(currentSeconds);
      const ghostH = 12;
      for (const [sid, sn] of this.sustainedNotes) {
        const timeAfterEnd = currentSeconds - sn.endSeconds;
        if (!sustainStillActive || timeAfterEnd >= 3.0) {
          this.sustainedNotes.delete(sid);
          continue;
        }
        const bw = this.barWidth(sn.midi);
        const x = this.noteX(sn.midi) + 1;
        const r = Math.min(cornerRadius, bw * 0.25);
        // Fade out over the last second of the 3s window
        const alpha = Math.min(0.32, 0.32 * (1 - Math.max(0, timeAfterEnd - 2.0)));
        this.sustainedNoteLayer.roundRect(x, hitY - ghostH, bw, ghostH, r);
        this.sustainedNoteLayer.fill({ color: sn.baseColor, alpha });
      }
    }

    // Update measure number labels
    if (this.opts.showMeasureNums && this.opts.measureStarts?.length) {
      let li = 0;
      const labels = this.measureLayer.children as PIXI.Text[];
      const viewportSeconds = this.opts.viewportSeconds;
      for (let i = 0; i < this.opts.measureStarts.length && li < labels.length; i++) {
        const sec = this.opts.measureStarts[i];
        const timeUntil = sec - currentSeconds;
        if (timeUntil < -0.5 || timeUntil > viewportSeconds + 0.5) continue;
        const y = hitY - timeUntil * pxPerSec;
        if (y < -15 || y > height + 15) continue;
        const lbl = labels[li++];
        lbl.visible = true;
        lbl.text = String(i + 1);
        lbl.y = y - 10;
      }
      for (let i = li; i < labels.length; i++) (labels[i] as PIXI.Text).visible = false;
    } else {
      for (const c of this.measureLayer.children) (c as PIXI.Text).visible = false;
    }

    // ── Beat lines ──────────────────────────────────────────────────────────
    if ((this.opts.showBeatLines ?? false) && this.opts.beatStarts?.length) {
      this.beatLayer.clear();
      // Build a Set of measure-start times (×100 for int comparison) for styling
      const mSet = new Set((this.opts.measureStarts ?? []).map((s) => Math.round(s * 100)));
      for (const sec of this.opts.beatStarts) {
        const timeUntil = sec - currentSeconds;
        if (timeUntil < -0.3 || timeUntil > viewportSeconds + 0.3) continue;
        const y = Math.round(hitY - timeUntil * pxPerSec);
        if (y < 0 || y > height + 1) continue;
        const isMeasure = mSet.has(Math.round(sec * 100));
        const dark = this.opts.darkMode !== false;
        this.beatLayer.rect(0, y, this.opts.width, isMeasure ? 1.5 : 1);
        // Dark mode: light blue-gray at low opacity. Light mode: darker blue-gray at higher opacity.
        this.beatLayer.fill({
          color: dark ? 0x8896b8 : 0x4a5568,
          alpha: isMeasure ? (dark ? 0.2 : 0.35) : dark ? 0.08 : 0.15,
        });
      }
    } else if (!(this.opts.showBeatLines ?? false)) {
      this.beatLayer.clear();
    }

    // ── Sustain pedal - "Ped" / "✱" markers + left-edge connector line ────────
    // "Ped" appears at the press position (bottom of each range, reaches the hit
    // line first).  "✱" appears at the release position (top of range, arrives
    // later).  A 1px line connects them on the left edge - same layout as printed
    // sheet music pedal notation, without any full-width bands obscuring notes.
    if ((this.opts.showSustainPedal ?? false) && this.opts.sustainRanges?.length) {
      this.sustainLineLayer.clear();
      const pool = this.sustainTextLayer.children as PIXI.Text[];
      for (const t of pool) t.visible = false;
      let ti = 0;

      const LABEL_H = 16; // approximate text height + gap
      let prevRelY = -999; // Y of the last "✱" placed - guards Ped overlap from above

      for (const range of this.opts.sustainRanges) {
        const startTimeUntil = range.startSeconds - currentSeconds;
        const endTimeUntil = range.endSeconds - currentSeconds;
        if (endTimeUntil < -0.5 || startTimeUntil > viewportSeconds + 0.5) continue;

        // topY = release (end) - higher on canvas (later in time)
        // botY = press  (start) - lower on canvas (sooner, approaches hit line first)
        const topY = Math.max(0, hitY - endTimeUntil * pxPerSec);
        const botY = Math.min(height + 14, hitY - startTimeUntil * pxPerSec);
        if (botY <= topY) continue;

        // 1 px connecting line on the left edge
        this.sustainLineLayer.rect(9, topY, 1, botY - topY);
        this.sustainLineLayer.fill({ color: 0xa855f7, alpha: 0.55 });

        const pedY = Math.min(botY - 14, height - 14);
        const relY = Math.max(2, topY - 13);

        // "Ped" - skip if it would sit on top of the previous "✱"
        const pedClear = pedY - prevRelY > LABEL_H;
        if (pedClear && ti < pool.length && botY >= -4 && botY <= height + 14) {
          const t = pool[ti++];
          t.text = "Ped";
          t.y = pedY;
          t.visible = true;
        }

        // "✱" - only if the band is tall enough to show both labels without crowding
        const bandPx = botY - topY;
        if (bandPx >= LABEL_H * 2 && ti < pool.length && topY >= -4 && topY <= height) {
          const t = pool[ti++];
          t.text = "✱";
          t.y = relY;
          t.visible = true;
          prevRelY = relY;
        }
      }
    } else if (!(this.opts.showSustainPedal ?? false)) {
      this.sustainLineLayer.clear();
      for (const t of this.sustainTextLayer.children as PIXI.Text[]) t.visible = false;
    }
  }

  showGhost(note: NoteEvent | null) {
    this.wake();
    if (!note) {
      this.ghostBar.visible = false;
      return;
    }
    const white = isWhite(note.midi);
    const w = (white ? this.whiteW : this.blackW) - 2;
    const x = this.noteX(note.midi) + 1;
    this.ghostBar.clear();
    this.ghostBar.roundRect(x, this.opts.height - 22, w, 16, 3);
    this.ghostBar.fill({ color: 0x6366f1, alpha: 0.5 });
    this.ghostBar.visible = true;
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
    this.ghostBar.visible = false;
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
    // Check whether any colour-affecting option actually CHANGED before merging,
    // because "x in opts" is always true when callers always pass the full options
    // object - triggering spurious resets that wipe all visible note bars.
    const needsReset =
      ("colorTheme" in opts && opts.colorTheme !== this.opts.colorTheme) ||
      ("customColors" in opts && opts.customColors !== this.opts.customColors) ||
      ("pitchPalette" in opts && opts.pitchPalette !== this.opts.pitchPalette) ||
      ("noteFilter" in opts && opts.noteFilter !== this.opts.noteFilter) ||
      ("showHandColors" in opts && opts.showHandColors !== this.opts.showHandColors) ||
      ("flats" in opts && opts.flats !== this.opts.flats) ||
      ("fallingNotesLabelMode" in opts &&
        opts.fallingNotesLabelMode !== this.opts.fallingNotesLabelMode) ||
      ("darkMode" in opts && opts.darkMode !== this.opts.darkMode) ||
      ("noteStyle" in opts && opts.noteStyle !== this.opts.noteStyle) ||
      ("showNoteOutline" in opts && opts.showNoteOutline !== this.opts.showNoteOutline);

    // Fingering toggle is cheaper - re-label active bars in place rather than
    // resetting (which would briefly clear all bars from the screen).
    const fingeringChanged =
      "showFingering" in opts && opts.showFingering !== this.opts.showFingering;

    const styleChanged = "impactStyle" in opts && opts.impactStyle !== this.opts.impactStyle;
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
    if ("darkMode" in opts) this.drawHitLine();
    if ("showBeatLines" in opts && !opts.showBeatLines) this.beatLayer.clear();
    if ("showSustainPedal" in opts && !opts.showSustainPedal) {
      this.sustainLineLayer.clear();
      for (const t of this.sustainTextLayer.children as PIXI.Text[]) t.visible = false;
    }
    // Turning off sustained notes: discard ghost state and clear the layer
    if ("showSustainedNotes" in opts && !opts.showSustainedNotes) {
      this.sustainedNotes.clear();
      this.sustainedNoteLayer?.clear();
    }
  }

  /** The bar and pedal labels, out from under a phone's camera */
  private placeLabels() {
    const x = Math.max(0, (this.opts.leftInset ?? 0) - 10); // (theirs is 10 already)
    this.measureLayer.x = x;
    this.sustainTextLayer.x = x;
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
    this.drawHitLine();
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
