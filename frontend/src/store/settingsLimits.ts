/**
 * What each setting may be. The settings of a backup can come from anyone, and
 * one the app doesn't know could stop it from starting, every time.
 */
import type { AppSettings } from "./useAppStore";
import { STAMPS } from "../utils/sheetInk";

type OfType<T> = {
  [K in keyof AppSettings]: AppSettings[K] extends T ? K : never;
}[keyof AppSettings];

/** Every value of every setting with named ones (a new one missing here is a type error) */
export const CHOICES: { [K in Exclude<OfType<string>, "theme">]: Record<AppSettings[K], unknown> } =
  (() => {
    const layouts = { falling: 1, sheet: 1, all: 1 };
    const labels = { none: 1, c_only: 1, white: 1, black: 1, all: 1 };
    const inks = { ink: 1, red: 1, blue: 1, green: 1, yellow: 1, pink: 1 };
    return {
      noteFilter: { all: 1, white: 1, black: 1, c_only: 1 },
      colorTheme: { violet: 1, classic: 1, ocean: 1, forest: 1, cascade: 1, custom: 1 },
      layoutMode: layouts,
      songLayoutMode: { "": 1, ...layouts },
      exerciseLayoutMode: layouts,
      noteLabelMode: labels,
      fallingNotesLabelMode: labels,
      sheetNoteLabelMode: labels,
      pitchColors: { off: 1, sheet: 1, all: 1 },
      sheetTurn: { scroll: 1, page: 1, next: 1 },
      pianoTheme: { white: 1, ivory: 1, soft: 1, harpsichord: 1 },
      keyboardStyle: { "2d": 1, "3d": 1 },
      impactStyle: { off: 1, bloom: 1, side: 1, trail: 1, glow: 1, ripple: 1 },
      instrument: { grand: 1, bright: 1, electric: 1, harpsichord: 1, honkytonk: 1 },
      waitForHand: { left: 1, right: 1, both: 1 },
      noteStyle: { pen: 1, clean: 1 },
      inkTool: { pen: 1, highlighter: 1, stamp: 1, text: 1, shape: 1, eraser: 1 },
      penColor: inks,
      highlighterColor: inks,
      stamp: STAMPS,
      stampColor: inks,
      textColor: inks,
      shape: { line: 1, arrow: 1, ellipse: 1, rect: 1 },
      shapeColor: inks,
    };
  })();

type Range = [min: number, max: number];
const PICKED: Range = [0, 2]; // one of three

/** From the least to the most of every setting with a number */
export const RANGES: Record<OfType<number>, Range> = {
  viewportSeconds: [1, 20],
  volume: [0, 1],
  transposeSemitones: [-6, 6],
  countInBars: PICKED,
  minNoteHeight: [4, 24],
  noteCornerRadius: [0, 12],
  renderOffset: [-200, 200],
  penSize: PICKED,
  highlighterSize: PICKED,
  stampSize: PICKED,
  textSize: PICKED,
  shapeSize: PICKED,
};
/** Those counted in whole numbers */
const WHOLE = new Set<string>([
  "transposeSemitones",
  "countInBars",
  "penSize",
  "highlighterSize",
  "stampSize",
  "textSize",
  "shapeSize",
]);

const NESTED: Record<string, Range> = {
  left: [0, 1],
  right: [0, 1],
  startPct: [25, 200],
  endPct: [25, 200],
  stepPct: [1, 100],
  currentPct: [25, 200],
};

const within = (value: number, [min, max]: Range) => value >= min && value <= max;

/** Whether the app can work with this value of a setting (its type is right already) */
export function isUsable(key: string, value: unknown): boolean {
  if (typeof value === "string")
    return (
      Object.hasOwn(CHOICES, key) && Object.hasOwn(CHOICES[key as keyof typeof CHOICES], value)
    );
  if (typeof value === "number")
    return (
      Object.hasOwn(RANGES, key) &&
      within(value, RANGES[key as keyof typeof RANGES]) &&
      (!WHOLE.has(key) || Number.isInteger(value))
    );
  return true;
}

/** The same, of a field of a setting with several */
export function isUsableField(field: string, value: unknown): boolean {
  if (typeof value === "string") return /^#[0-9a-f]{6}$/i.test(value); // a colour
  if (typeof value === "number")
    return Object.hasOwn(NESTED, field) && within(value, NESTED[field]);
  return true;
}
