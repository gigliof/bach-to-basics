import * as PIXI from "pixi.js";
import { isBlackKey, midiToPitch, midiToNoteName } from "@bach-to-basics/shared";
import type { NoteEvent } from "@bach-to-basics/shared";
import type { CustomColors, NoteLabelMode } from "../../store/useAppStore";
import { lighten, hexToNum } from "../../utils/colorUtils";
import { renderOnDemand } from "../../utils/renderOnDemand";
import { textColorOn } from "../../utils/sheetNoteLabels";
import type { FingerCue } from "../../utils/fingerCues";
import { isFlat } from "../../utils/noteSpelling";
import { pitchColorNum, type PitchPalette } from "../../utils/pitchColors";

// ── Layout constants ──────────────────────────────────────────────────────────
const MIDI_MIN = 21; // A0
const MIDI_MAX = 108; // C8

function isWhite(midi: number) {
  return !isBlackKey(midi);
}
const WHITE_COUNT = Array.from({ length: MIDI_MAX - MIDI_MIN + 1 }, (_, i) => MIDI_MIN + i).filter(
  isWhite
).length;

// ── Color tokens ──────────────────────────────────────────────────────────────
const C_WHITE_TOP = 0xc4c4bc; // subtle shadow at key hinge
const C_WHITE_MID = 0xf5f5f0; // main key face
const C_WHITE_BTM = 0xe4e4dc; // front edge shadow

const C_BORDER = 0x9a9a90;
const C_LABEL = 0x6b7280;

// Active state colors (hand-aware)
const C_PLAYBACK = 0xb59fe2;
const C_INPUT = 0x62c48d;
const C_LEFT = 0xa184da;
const C_RIGHT = 0x5dbccd;

// ── Gradient factory ──────────────────────────────────────────────────────────
function lg(stops: Array<[number, number | string]>): PIXI.FillGradient {
  return new PIXI.FillGradient({
    type: "linear",
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    textureSpace: "local",
    colorStops: stops.map(([offset, color]) => ({ offset, color })),
  });
}

// ── Key color factories (themed) ──────────────────────────────────────────────
function whiteKeyColors(ivory: boolean): { top: number; mid: number; btm: number } {
  return ivory
    ? { top: 0xcdc8a8, mid: 0xfff8e7, btm: 0xe8e0c8 }
    : { top: C_WHITE_TOP, mid: C_WHITE_MID, btm: C_WHITE_BTM };
}

// Pre-built gradient factories for the ~10 possible states
const GRAD = {
  whiteNormal: (ivory: boolean) => {
    const c = whiteKeyColors(ivory);
    return lg([
      [0, c.top],
      [0.07, c.mid],
      [0.88, c.mid],
      [1, c.btm],
    ]);
  },
  // Horizontal overlay: soft shadow down each side, transparent in the middle.
  // Overlaid on the (vertical) white-key gradient, it makes each white key read
  // as rounded / raised instead of a flat slab - the main "fuller, more real"
  // cue (black keys sit between white keys and cast a soft shadow onto them).
  whiteSideShade: () =>
    new PIXI.FillGradient({
      type: "linear",
      start: { x: 0, y: 0 },
      end: { x: 1, y: 0 },
      textureSpace: "local",
      colorStops: [
        { offset: 0, color: "rgba(0,0,0,0.10)" },
        { offset: 0.16, color: "rgba(0,0,0,0)" },
        { offset: 0.84, color: "rgba(0,0,0,0)" },
        { offset: 1, color: "rgba(0,0,0,0.10)" },
      ],
    }),
  // Subtle dimension via the gradient alone: a soft sheen at the top, dark
  // body, and a slightly lighter "front lip" at the bottom so the key isn't a
  // flat 100% black slab. (Kept restrained - stronger glossy/face attempts read
  // as plasticky on our renderer.)
  blackNormal: () =>
    lg([
      [0, 0x34343f], // top sheen - catches a bit of light
      [0.18, 0x1c1c24],
      [0.82, 0x141419], // darkest part of the body
      [1, 0x3a3a46], // lighter front lip at the bottom
    ]),
  activeWhite: (base: number) =>
    lg([
      [0, 0x050508], // deep hinge shadow
      [0.12, lighten(base, 0.58)],
      [0.22, base],
      [0.83, base],
      [1, lighten(base, 1.45)], // bright front lip
    ]),
  activeBlack: (base: number) =>
    lg([
      [0, lighten(base, 0.6)],
      [0.5, base],
      [1, lighten(base, 1.5)],
    ]),
};

export interface PianoKeyboardOptions {
  width: number;
  height: number;
  noteLabelMode: NoteLabelMode;
  pianoTheme: "white" | "ivory";
  showFingering: boolean;
  showHandColors: boolean;
  /** The black keys called by their flat (see flatPitches) */
  flats: number;
  customColors?: CustomColors;
  /** Light pressed keys by pitch with this palette instead of by hand (null: off) */
  pitchPalette?: PitchPalette | null;
  onKeyPress?: (midi: number) => void;
  onKeyRelease?: (midi: number) => void;
}

interface KeyState {
  playbackActive: boolean;
  inputActive: boolean;
  hand: "left" | "right" | null;
  finger: number | null;
  hovered: boolean;
}

// ── Main class ────────────────────────────────────────────────────────────────
export class PianoKeyboard {
  app: PIXI.Application;
  private _initialized = false;

  private keyContainers = new Map<number, PIXI.Container>();
  private keys = new Map<number, PIXI.Graphics>();
  private keyLabels = new Map<number, PIXI.Text>();
  /** Finger badge per key (circle + number), shown for the current finger cues */
  private fingerBadges = new Map<
    number,
    { box: PIXI.Container; bg: PIXI.Graphics; text: PIXI.Text }
  >();
  private cues = new Map<number, FingerCue>();
  /** Key previewed from the sheet (Pencil/mouse hovering a note), tinted in its hand colour */
  private preview: { midi: number; hand: FingerCue["hand"] } | null = null;
  private keyStates = new Map<number, KeyState>();
  private opts: PianoKeyboardOptions;

  private whiteW = 0;
  private whiteH = 0;
  private blackW = 0;
  private blackH = 0;
  private keyX = new Map<number, number>();

  // Gradient cache - keyed by "white|black-normal|#hexcolor"
  private gradCache = new Map<string, PIXI.FillGradient>();

  // Drag-to-play tracking
  private isPointerDown = false;
  private dragKeys = new Set<number>();
  private readonly onWindowPointerUp: (e: PointerEvent) => void;

  private destroyed = false;

  constructor(_canvas: HTMLCanvasElement, opts: PianoKeyboardOptions) {
    this.opts = opts;
    this.app = new PIXI.Application();
    this.onWindowPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      this.isPointerDown = false;
      for (const m of this.dragKeys) this.opts.onKeyRelease?.(m);
      this.dragKeys.clear();
    };
  }

  /** Keeps the canvas redrawing for a moment; it sleeps when nothing changes. */
  private wake: (forMs?: number) => void = () => {};

  async init(canvas: HTMLCanvasElement) {
    await this.app.init({
      canvas,
      width: this.opts.width,
      height: this.opts.height,
      backgroundAlpha: 0,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
      ...(import.meta.env.DEV ? { preserveDrawingBuffer: true } : {}),
    });
    if (this.destroyed) return this.app.destroy(false, { children: true });
    window.addEventListener("pointerup", this.onWindowPointerUp);
    this.computeLayout();
    this.drawKeys();
    this._initialized = true;
    // Redraw only while something changes (see renderOnDemand)
    this.wake = renderOnDemand(this.app);
    this.wake();
  }

  // ── Layout ────────────────────────────────────────────────────────────────

  private computeLayout() {
    const { width, height } = this.opts;
    this.whiteW = width / WHITE_COUNT;
    this.whiteH = height;
    this.blackW = this.whiteW * 0.58;
    this.blackH = height * 0.6;

    let wi = 0;
    for (let midi = MIDI_MIN; midi <= MIDI_MAX; midi++) {
      if (isWhite(midi)) {
        this.keyX.set(midi, wi * this.whiteW);
        wi++;
      }
    }
    for (let midi = MIDI_MIN; midi <= MIDI_MAX; midi++) {
      if (!isWhite(midi)) {
        const lx = this.keyX.get(midi - 1) ?? 0;
        this.keyX.set(midi, lx + this.whiteW - this.blackW / 2);
      }
    }
  }

  private drawKeys() {
    this.wake();
    const root = new PIXI.Container();
    const whiteLayer = new PIXI.Container();
    const blackLayer = new PIXI.Container();

    for (let midi = MIDI_MIN; midi <= MIDI_MAX; midi++) {
      const white = isWhite(midi);
      const x = this.keyX.get(midi) ?? 0;
      const w = white ? this.whiteW : this.blackW;
      const h = white ? this.whiteH : this.blackH;

      const container = new PIXI.Container();
      container.x = x;
      container.interactive = true;
      container.cursor = "pointer";

      // Draw shape
      const g = new PIXI.Graphics();
      this.paintKey(g, w, h, white, false, null, null, false);
      container.addChild(g);

      // Note label (created for every key; text/visibility set by noteLabelMode)
      {
        const labelStr = this.noteLabel(midi);
        const lFontSz = white ? Math.max(7, this.whiteW * 0.42) : Math.max(6, this.blackW * 0.55);
        const label = new PIXI.Text({
          text: labelStr,
          style: {
            fontSize: lFontSz,
            fill: white ? C_LABEL : 0xaaaaaa,
            fontFamily: "Space Grotesk, system-ui, sans-serif",
            fontWeight: "600",
          },
        });
        label.anchor.set(0.5, 1);
        label.x = w / 2;
        label.y = white ? h - 5 : h - 3;
        label.visible = labelStr.length > 0;
        container.addChild(label);
        this.keyLabels.set(midi, label);
      }

      // Finger badge (filled in by updateBadge from the current finger cues).
      // Inside the key's container, so it moves with the key-press animation.
      {
        const box = new PIXI.Container();
        box.x = w / 2;
        box.y = white ? h * 0.62 : h * 0.7;
        box.visible = false;
        const bg = new PIXI.Graphics();
        const text = new PIXI.Text({
          text: "",
          style: {
            fontSize: 10,
            fill: 0xffffff,
            fontFamily: "Space Grotesk, system-ui, sans-serif",
            fontWeight: "700",
          },
        });
        text.anchor.set(0.5, 0.5);
        box.addChild(bg, text);
        container.addChild(box);
        this.fingerBadges.set(midi, { box, bg, text });
      }

      // Click + drag-to-play handlers
      container.on("pointerdown", () => {
        this.isPointerDown = true;
        if (!this.dragKeys.has(midi)) {
          this.opts.onKeyPress?.(midi);
          this.dragKeys.add(midi);
        }
      });
      container.on("pointerover", () => {
        if (this.isPointerDown && !this.dragKeys.has(midi)) {
          this.opts.onKeyPress?.(midi);
          this.dragKeys.add(midi);
        }
        // Hover highlight
        const st = this.keyStates.get(midi);
        if (st && !st.hovered) {
          st.hovered = true;
          this.redrawKey(midi);
        }
      });
      container.on("pointerout", () => {
        if (this.dragKeys.has(midi)) {
          this.opts.onKeyRelease?.(midi);
          this.dragKeys.delete(midi);
        }
        // Remove hover highlight
        const st = this.keyStates.get(midi);
        if (st && st.hovered) {
          st.hovered = false;
          this.redrawKey(midi);
        }
      });

      this.keys.set(midi, g);
      this.keyContainers.set(midi, container);
      this.keyStates.set(midi, {
        playbackActive: false,
        inputActive: false,
        hand: null,
        finger: null,
        hovered: false,
      });

      if (white) whiteLayer.addChild(container);
      else blackLayer.addChild(container);
    }

    root.addChild(whiteLayer, blackLayer);
    this.app.stage.addChild(root);
    // Rebuilt keys (e.g. after a resize) get the current cues back
    for (const midi of this.cues.keys()) this.updateBadge(midi);
  }

  // ── Painting ──────────────────────────────────────────────────────────────

  private getGrad(key: string, factory: () => PIXI.FillGradient): PIXI.FillGradient {
    let g = this.gradCache.get(key);
    if (!g) {
      g = factory();
      this.gradCache.set(key, g);
    }
    return g;
  }

  private paintKey(
    g: PIXI.Graphics,
    w: number,
    h: number,
    white: boolean,
    active: boolean,
    activeColor: number | null,
    _hand: "left" | "right" | null,
    hovered = false
  ) {
    g.clear();
    const r = white ? 4 : 3;

    const ivory = this.opts.pianoTheme === "ivory";

    let fill: PIXI.FillGradient | number;
    if (!active) {
      fill = white
        ? this.getGrad(ivory ? "wn-iv" : "wn", () => GRAD.whiteNormal(ivory))
        : this.getGrad("bn", GRAD.blackNormal);
    } else {
      const base = activeColor ?? C_PLAYBACK;
      const hexKey = (white ? "aw" : "ab") + base.toString(16);
      fill = white
        ? this.getGrad(hexKey, () => GRAD.activeWhite(base))
        : this.getGrad(hexKey, () => GRAD.activeBlack(base));
    }

    // Main shape
    g.roundRect(0.5, 0.5, w - 1, h - 1, r);
    g.fill(fill);

    // ── Active white key: depth / pressed look ─────────────────────────────
    if (active && white) {
      // Keybed shadow strip at bottom (felt bumper contact)
      g.rect(1, h - 4, w - 2, 4);
      g.fill({ color: 0x000000, alpha: 0.4 });
      // Side edge depth shadows
      g.rect(0.5, h * 0.08, 2, h * 0.88);
      g.fill({ color: 0x000000, alpha: 0.1 });
      g.rect(w - 2.5, h * 0.08, 2, h * 0.88);
      g.fill({ color: 0x000000, alpha: 0.1 });
    }

    // ── Inactive white key: soft side shading for a rounded, fuller look ────
    if (white && !active) {
      g.roundRect(0.5, 0.5, w - 1, h - 1, r);
      g.fill(this.getGrad("wshade", GRAD.whiteSideShade));
    }

    // White highlight strip at top of active black keys
    if (active && !white && h > 10) {
      g.roundRect(1, 1, w - 2, Math.min(h * 0.12, 6), r * 0.4);
      g.fill({ color: 0xffffff, alpha: 0.28 });
      // Subtle colored glow at bottom of active black key
      g.rect(1, h - 5, w - 2, 4);
      g.fill({ color: activeColor ?? C_PLAYBACK, alpha: 0.25 });
    }

    // Border
    if (white) {
      g.roundRect(0.5, 0.5, w - 1, h - 1, r);
      g.stroke({ width: 1, color: active ? 0x00000033 : C_BORDER });
    }

    // Black key inner shadow on left/right edges (inactive)
    if (!white && !active) {
      g.rect(0, 4, 1, h - 8);
      g.fill({ color: 0x000000, alpha: 0.35 });
      g.rect(w - 1, 4, 1, h - 8);
      g.fill({ color: 0x000000, alpha: 0.35 });
    }

    // Hover overlay - subtle white sheen on non-active keys
    if (hovered && !active) {
      if (white) {
        g.roundRect(0.5, 0.5, w - 1, h - 1, r);
        g.fill({ color: 0xffffff, alpha: 0.22 });
      } else {
        g.roundRect(1, 1, w - 2, h - 2, r);
        g.fill({ color: 0xffffff, alpha: 0.14 });
      }
    }
  }

  private redrawKey(midi: number) {
    this.wake();
    const g = this.keys.get(midi);
    const state = this.keyStates.get(midi);
    const cont = this.keyContainers.get(midi);
    if (!g || !state || !cont) return;

    const white = isWhite(midi);
    const w = white ? this.whiteW : this.blackW;
    const h = white ? this.whiteH : this.blackH;
    const active = state.playbackActive || state.inputActive;

    // 3D press: shift container down when active
    const pressOffset = active ? (white ? 5 : 3) : 0;
    cont.y = pressOffset;

    let color: number | null = null;
    if (active) {
      const cc = this.opts.customColors;
      if (this.opts.pitchPalette) {
        color = pitchColorNum(midi, this.opts.pitchPalette === "dark");
      } else if (this.opts.showHandColors && state.hand) {
        color =
          state.hand === "left"
            ? cc
              ? hexToNum(cc.leftHand)
              : C_LEFT
            : cc
              ? hexToNum(cc.rightHand)
              : C_RIGHT;
      } else if (state.inputActive) {
        color = C_INPUT;
      } else {
        color = cc ? hexToNum(cc.unknown) : C_PLAYBACK;
      }
    }

    this.paintKey(g, w, h, white, active, color, state.hand, !active && state.hovered);

    // Preview tint (a note hovered on the sheet): a clear hand-coloured wash
    if (this.preview?.midi === midi && !active) {
      const tint = hexToNum(this.badgeColor(this.preview.hand));
      g.roundRect(1, 1, w - 2, h - 2, 3);
      g.fill({ color: tint, alpha: white ? 0.45 : 0.6 });
      g.roundRect(1, 1, w - 2, h - 2, 3);
      g.stroke({ width: 2, color: tint, alpha: 0.95 });
    }
  }

  /** Highlight the key of a note previewed on the sheet (null clears it). */
  setPreview(midi: number | null, hand: FingerCue["hand"] | null) {
    const old = this.preview?.midi ?? null;
    this.preview = midi === null ? null : { midi, hand: hand ?? "unknown" };
    if (old !== null && old !== midi) this.redrawKey(old);
    if (midi !== null) this.redrawKey(midi);
  }

  /**
   * Show finger badges for these keys (MIDI -> finger + hand), replacing the
   * previous set. Only keys whose badge actually changes are redrawn.
   */
  setFingerCues(cues: Map<number, FingerCue>) {
    const changed = new Set<number>();
    for (const [midi, c] of cues) {
      const old = this.cues.get(midi);
      if (!old || old.finger !== c.finger || old.hand !== c.hand) changed.add(midi);
    }
    for (const midi of this.cues.keys()) if (!cues.has(midi)) changed.add(midi);
    this.cues = new Map(cues);
    for (const midi of changed) this.updateBadge(midi);
  }

  private badgeColor(hand: FingerCue["hand"]): string {
    if (!this.opts.showHandColors) return "#64748b";
    const cc = this.opts.customColors;
    const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
    if (hand === "left") return cc?.leftHand ?? hex(C_LEFT);
    if (hand === "right") return cc?.rightHand ?? hex(C_RIGHT);
    return cc?.unknown ?? hex(C_PLAYBACK);
  }

  private updateBadge(midi: number) {
    const badge = this.fingerBadges.get(midi);
    if (!badge) return;
    const cue = this.opts.showFingering ? this.cues.get(midi) : undefined;
    this.wake();
    if (!cue) {
      badge.box.visible = false;
      return;
    }
    const white = isWhite(midi);
    const d = white ? Math.min(this.whiteW * 0.8, 24) : Math.min(this.blackW * 0.95, 20);
    const color = this.badgeColor(cue.hand);
    badge.bg.clear();
    badge.bg.circle(0, 0, d / 2).fill(hexToNum(color));
    badge.bg.circle(0, 0, d / 2).stroke({ width: 1.5, color: 0xffffff, alpha: 0.9 });
    badge.text.text = String(cue.finger);
    badge.text.style.fontSize = Math.max(8, d * 0.62);
    badge.text.style.fill = textColorOn(color);
    badge.box.visible = true;
  }

  private noteLabel(midi: number): string {
    const mode = this.opts.noteLabelMode ?? "none";
    if (mode === "none") return "";
    const white = isWhite(midi);
    if (mode === "c_only") {
      // Show full pitch (e.g. "C4") only for C notes
      return midi % 12 === 0 ? midiToPitch(midi) : "";
    }
    if (mode === "white" && !white) return "";
    if (mode === "black" && white) return "";
    // "white", "black", "all": show note name class only (no octave)
    return midiToNoteName(midi, isFlat(this.opts.flats, midi));
  }

  // ── Public API ────────────────────────────────────────────────────────────

  noteOn(note: NoteEvent, source: "playback" | "input") {
    const state = this.keyStates.get(note.midi);
    if (!state) return;
    if (source === "playback") {
      state.playbackActive = true;
      state.hand = note.hand === "unknown" ? null : (note.hand as "left" | "right");
      state.finger = note.finger;
    } else {
      state.inputActive = true;
    }
    this.redrawKey(note.midi);
  }

  noteOff(note: NoteEvent, source: "playback" | "input") {
    const state = this.keyStates.get(note.midi);
    if (!state) return;
    if (source === "playback") {
      state.playbackActive = false;
      if (!state.inputActive) {
        state.hand = null;
        state.finger = null;
      }
    } else {
      state.inputActive = false;
    }
    this.redrawKey(note.midi);
  }

  inputNoteOn(midi: number) {
    const state = this.keyStates.get(midi);
    if (!state) return;
    state.inputActive = true;
    this.redrawKey(midi);
  }

  inputNoteOff(midi: number) {
    const state = this.keyStates.get(midi);
    if (!state) return;
    state.inputActive = false;
    this.redrawKey(midi);
  }

  reset() {
    this.wake();
    for (const [midi] of this.keys) {
      const state = this.keyStates.get(midi);
      if (state) {
        state.playbackActive = false;
        state.inputActive = false;
        state.hand = null;
        state.finger = null;
        state.hovered = false;
      }
      this.redrawKey(midi);
    }
  }

  setOptions(opts: Partial<PianoKeyboardOptions>) {
    this.wake();
    const needsFullRebuild =
      ("pianoTheme" in opts && opts.pianoTheme !== this.opts.pianoTheme) ||
      ("noteLabelMode" in opts && opts.noteLabelMode !== this.opts.noteLabelMode) ||
      ("flats" in opts && opts.flats !== this.opts.flats);

    Object.assign(this.opts, opts);

    if (needsFullRebuild) {
      // Full key rebuild - clears gradient cache, recomputes layout, redraws all keys
      this.resize(this.opts.width, this.opts.height);
      return;
    }

    // Light update: refresh note labels in place
    for (const [midi, label] of this.keyLabels) {
      const text = this.noteLabel(midi);
      label.text = text;
      label.visible = text.length > 0;
    }
    // Redraw any currently-active keys so color changes take effect immediately
    if ("customColors" in opts || "showHandColors" in opts || "pitchPalette" in opts) {
      for (const [midi, state] of this.keyStates) {
        if (state.playbackActive || state.inputActive) this.redrawKey(midi);
      }
    }
    // Finger badges follow the fingering toggle and the hand colours
    if ("showFingering" in opts || "customColors" in opts || "showHandColors" in opts) {
      for (const midi of this.fingerBadges.keys()) this.updateBadge(midi);
    }
  }

  resize(width: number, height: number) {
    this.wake();
    if (!this._initialized) return;
    this.opts.width = width;
    this.opts.height = height;
    this.app.renderer.resize(width, height);

    // Destroy cached gradients so they get rebuilt at new dimensions
    for (const g of this.gradCache.values()) g.destroy();
    this.gradCache.clear();

    this.keyX.clear();
    this.keys.clear();
    this.keyContainers.clear();
    this.keyLabels.clear();
    this.fingerBadges.clear();
    this.keyStates.clear();
    this.app.stage.removeChildren();
    this.computeLayout();
    this.drawKeys();
  }

  destroy() {
    this.destroyed = true; // still starting: init() clears up when it's done
    window.removeEventListener("pointerup", this.onWindowPointerUp);
    if (this._initialized) {
      // The keys go first: they still use the gradients
      this.app.destroy(false, { children: true });
      for (const g of this.gradCache.values()) g.destroy();
      this.gradCache.clear();
    }
  }
}
