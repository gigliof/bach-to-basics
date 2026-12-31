/** One falling note: its bar, its colours and the name on it. */
import * as PIXI from "pixi.js";
import { isBlackKey } from "@bach-to-basics/shared";
import type { NoteEvent } from "@bach-to-basics/shared";
import {
  COLOR_PRESET_VALUES,
  type ColorTheme,
  type CustomColors,
  type NoteStyle,
} from "../../store/useAppStore";
import { hexToNum, mixColor } from "../../utils/colorUtils";
import { textColorOn } from "../../utils/sheetNoteLabels";
import { UI_FONT, UI_FONT_SCALE } from "../../utils/uiFont";
import { penOutline, penSeed } from "./penNote";

/** The note names on the bars: read at a glance, so larger, and not thickened */
const NOTE_LABEL_SCALE = UI_FONT_SCALE * 1.2;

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

export function noteColor(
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
export function makeGradient(base: number): PIXI.FillGradient {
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
export const PEN_ROUNDER = 1.75;

// ── NoteBar ───────────────────────────────────────────────────────────────────
export class NoteBar {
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
