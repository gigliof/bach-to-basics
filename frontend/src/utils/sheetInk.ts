/**
 * Geometry for hand-drawn annotations on the sheet music.
 *
 * Strokes are stored relative to a bar's box (see InkStroke), so they follow
 * the music when alphaTab lays the score out again. Here they are turned into
 * pixels in alphaTab's host space (the same space as the bar and note boxes),
 * outlined with perfect-freehand for a pen-like line, and hit-tested for the
 * eraser.
 */
import { getStroke } from "perfect-freehand";
import type {
  InkColor,
  InkMark,
  InkShape,
  InkShapeKind,
  InkStamp,
  InkStampKind,
  InkStroke,
  InkText,
  InkTool,
} from "@bach-to-basics/shared";
import type { SheetBarBox } from "./sheetEditing";

/** A point in host pixels, with the pen's pressure (0-1) */
export type InkPoint = [x: number, y: number, pressure: number];

/** Pen widths in pixels at the score's current size, fine to bold */
export const PEN_SIZES = [1.6, 2.8, 4.8] as const;
/** Highlighter widths in pixels */
export const HIGHLIGHTER_SIZES = [10, 16, 24] as const;

export const PEN_COLORS: InkColor[] = ["ink", "red", "blue", "green"];
export const HIGHLIGHTER_COLORS: InkColor[] = ["yellow", "green", "pink", "blue"];

const COLOR_HEX: Record<Exclude<InkColor, "ink">, { pen: string; highlighter: string }> = {
  red: { pen: "#cf5555", highlighter: "#f0a0a0" },
  blue: { pen: "#4f7fd0", highlighter: "#98bdee" },
  green: { pen: "#3f9a63", highlighter: "#98dbb0" },
  yellow: { pen: "#b5852a", highlighter: "#f3d973" },
  pink: { pen: "#c9588f", highlighter: "#eda6c9" },
};

/** CSS colour of a stroke. "ink" is the score's own notation colour. */
export function inkCss(
  color: InkColor,
  tool: InkTool | "stamp" | "text" | "shape",
  notation: string
): string {
  if (color === "ink") return notation;
  return COLOR_HEX[color][tool === "highlighter" ? "highlighter" : "pen"];
}

/** The bar a stroke starting at (x, y) belongs to: the one under it, else the nearest. */
export function anchorBar(bars: SheetBarBox[], x: number, y: number): SheetBarBox | null {
  let best: SheetBarBox | null = null;
  let bestDist = Infinity;
  for (const b of bars) {
    const dx = Math.max(b.x - x, 0, x - (b.x + b.w));
    const dy = Math.max(b.y - y, 0, y - (b.y + b.h));
    const d = Math.hypot(dx, dy);
    if (d < bestDist) {
      best = b;
      bestDist = d;
    }
  }
  return best;
}

const round = (v: number) => Math.round(v * 10000) / 10000;

/** Pixels -> a stroke anchored to `bar`. */
export function toStroke(
  points: InkPoint[],
  bar: SheetBarBox,
  opts: { id: string; tool: InkTool; color: InkColor; sizePx: number }
): InkStroke {
  const flat: number[] = [];
  for (const [x, y, p] of points)
    flat.push(round((x - bar.x) / bar.w), round((y - bar.y) / bar.h), round(p));
  return {
    id: opts.id,
    tool: opts.tool,
    color: opts.color,
    bar: bar.index,
    size: round(opts.sizePx / bar.h),
    points: flat,
  };
}

/** A stroke laid out on the current bars, in pixels; null if its bar isn't shown. */
export interface PlacedStroke {
  stroke: InkStroke;
  points: InkPoint[];
  sizePx: number;
}

export function placeStroke(
  stroke: InkStroke,
  barsByIndex: Map<number, SheetBarBox>
): PlacedStroke | null {
  const bar = barsByIndex.get(stroke.bar);
  if (!bar) return null;
  const points: InkPoint[] = [];
  for (let i = 0; i + 2 < stroke.points.length; i += 3)
    points.push([
      bar.x + stroke.points[i]! * bar.w,
      bar.y + stroke.points[i + 1]! * bar.h,
      stroke.points[i + 2]!,
    ]);
  return { stroke, points, sizePx: stroke.size * bar.h };
}

/** Bars by index (the first box wins if a bar were drawn twice). */
export function indexBars(bars: SheetBarBox[]): Map<number, SheetBarBox> {
  const map = new Map<number, SheetBarBox>();
  for (const b of bars) if (!map.has(b.index)) map.set(b.index, b);
  return map;
}

/**
 * SVG path of a stroke's outline. A pen thins and thickens with the
 * Pencil's pressure (a mouse has none, so it is simulated from speed); a
 * highlighter keeps an even width.
 */
export function strokePath(
  points: InkPoint[],
  sizePx: number,
  tool: InkTool,
  opts: { pressure: boolean; last: boolean }
): string {
  if (!points.length) return "";
  const outline = getStroke(points, {
    size: sizePx,
    thinning: tool === "pen" ? 0.55 : 0,
    smoothing: 0.5,
    streamline: tool === "pen" ? 0.4 : 0.6,
    simulatePressure: tool === "pen" && !opts.pressure,
    last: opts.last,
    start: { cap: true },
    end: { cap: true },
  });
  if (outline.length < 2) return "";
  // Quadratic curves through the midpoints: a smooth closed outline
  let d = `M${outline[0]![0].toFixed(1)},${outline[0]![1].toFixed(1)}Q`;
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i]!;
    const [x1, y1] = outline[(i + 1) % outline.length]!;
    d += `${x0.toFixed(1)},${y0.toFixed(1)} ${((x0 + x1) / 2).toFixed(1)},${((y0 + y1) / 2).toFixed(1)} `;
  }
  return d + "Z";
}

/** Did a point (with the eraser's radius) touch this stroke? */
export function hitsStroke(placed: PlacedStroke, x: number, y: number, radius: number): boolean {
  const reach = radius + placed.sizePx / 2;
  const pts = placed.points;
  if (pts.length === 1) return Math.hypot(pts[0]![0] - x, pts[0]![1] - y) <= reach;
  for (let i = 0; i + 1 < pts.length; i++) {
    if (distToSegment(x, y, pts[i]!, pts[i + 1]!) <= reach) return true;
  }
  return false;
}

function distToSegment(px: number, py: number, a: InkPoint, b: InkPoint): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2)) : 0;
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

// ── Stamps ───────────────────────────────────────────────────────────────────

/** Stamp sizes as multiples of the score's own music font size */
export const STAMP_SIZES = [0.75, 1, 1.35] as const;
export const STAMP_COLORS: InkColor[] = PEN_COLORS;

export interface StampDef {
  /** SMuFL code point in Bravura, the music font alphaTab already loads */
  char: string;
  label: string;
  /** Glyph bounds in ems [x0, y0, x1, y1], y pointing up from the baseline */
  box: [number, number, number, number];
}

/** The stamps, in the order the picker shows them */
export const STAMPS: Record<InkStampKind, StampDef> = {
  pp: { char: "\uE52B", label: "pianissimo", box: [-0.082, -0.142, 0.728, 0.274] },
  p: { char: "\uE520", label: "piano", box: [-0.089, -0.142, 0.366, 0.274] },
  mp: { char: "\uE52C", label: "mezzo-piano", box: [-0.02, -0.142, 0.825, 0.274] },
  mf: { char: "\uE52D", label: "mezzo-forte", box: [-0.02, -0.165, 0.818, 0.431] },
  f: { char: "\uE522", label: "forte", box: [-0.141, -0.152, 0.364, 0.444] },
  ff: { char: "\uE52F", label: "fortissimo", box: [-0.135, -0.152, 0.61, 0.444] },
  sfz: { char: "\uE539", label: "sforzando", box: [0, -0.152, 0.733, 0.444] },
  fp: { char: "\uE534", label: "forte-piano", box: [-0.141, -0.152, 0.619, 0.444] },
  cresc: { char: "\uE53E", label: "crescendo", box: [0.004, 0.093, 0.736, 0.356] },
  dim: { char: "\uE53F", label: "diminuendo", box: [0.004, 0.093, 0.736, 0.356] },
  accent: { char: "\uE4A0", label: "accent", box: [0, 0.001, 0.339, 0.245] },
  staccato: { char: "\uE4A2", label: "staccato", box: [0, 0, 0.084, 0.084] },
  tenuto: { char: "\uE4A4", label: "tenuto", box: [-0.001, 0, 0.338, 0.048] },
  marcato: { char: "\uE4AC", label: "marcato", box: [-0.001, -0.001, 0.235, 0.253] },
  fermata: { char: "\uE4C0", label: "fermata", box: [0.003, -0.003, 0.605, 0.329] },
  breath: { char: "\uE4CE", label: "breath mark", box: [0.001, 0.002, 0.152, 0.251] },
  caesura: { char: "\uE4D1", label: "caesura", box: [0, -0.001, 0.384, 0.532] },
  ped: { char: "\uE650", label: "pedal down", box: [0, -0.008, 1.019, 0.555] },
  pedUp: { char: "\uE655", label: "pedal up", box: [0, 0, 0.45, 0.45] },
  finger1: { char: "\uE881", label: "finger 1", box: [0.01, 0, 0.256, 0.372] },
  finger2: { char: "\uE882", label: "finger 2", box: [0.01, -0.006, 0.329, 0.375] },
  finger3: { char: "\uE883", label: "finger 3", box: [0.01, -0.008, 0.306, 0.375] },
  finger4: { char: "\uE884", label: "finger 4", box: [0.01, 0, 0.313, 0.372] },
  finger5: { char: "\uE885", label: "finger 5", box: [0.01, -0.008, 0.327, 0.373] },
};

export const STAMP_GROUPS: { name: string; stamps: InkStampKind[] }[] = [
  { name: "Dynamics", stamps: ["pp", "p", "mp", "mf", "f", "ff", "sfz", "fp", "cresc", "dim"] },
  {
    name: "Articulation",
    stamps: ["accent", "staccato", "tenuto", "marcato", "fermata", "breath", "caesura"],
  },
  { name: "Pedal", stamps: ["ped", "pedUp"] },
  { name: "Fingers", stamps: ["finger1", "finger2", "finger3", "finger4", "finger5"] },
];

export const isStampKind = (v: unknown): v is InkStampKind =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(STAMPS, v);

export const isStamp = (m: InkMark): m is InkStamp => m.tool === "stamp";

/** A stamp centred on (x, y), in host pixels -> anchored to `bar`. */
export function toStamp(
  x: number,
  y: number,
  bar: SheetBarBox,
  opts: { id: string; stamp: InkStampKind; color: InkColor; fontPx: number }
): InkStamp {
  return {
    id: opts.id,
    tool: "stamp",
    stamp: opts.stamp,
    color: opts.color,
    bar: bar.index,
    x: round((x - bar.x) / bar.w),
    y: round((y - bar.y) / bar.h),
    size: round(opts.fontPx / bar.h),
  };
}

/** A stamp laid out on the current bars, in pixels; null if its bar isn't shown. */
export interface PlacedStamp {
  stamp: InkStamp;
  /** Centre */
  x: number;
  y: number;
  fontPx: number;
  /** Where the glyph's text origin goes so that it is centred on (x, y) */
  originX: number;
  originY: number;
  /** The glyph's box */
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function placeStamp(
  stamp: InkStamp,
  barsByIndex: Map<number, SheetBarBox>
): PlacedStamp | null {
  const bar = barsByIndex.get(stamp.bar);
  const def = STAMPS[stamp.stamp];
  if (!bar || !def) return null;
  const x = bar.x + stamp.x * bar.w;
  const y = bar.y + stamp.y * bar.h;
  const fontPx = stamp.size * bar.h;
  const [x0, y0, x1, y1] = def.box;
  const halfW = ((x1 - x0) / 2) * fontPx;
  const halfH = ((y1 - y0) / 2) * fontPx;
  return {
    stamp,
    x,
    y,
    fontPx,
    originX: x - ((x0 + x1) / 2) * fontPx,
    originY: y + ((y0 + y1) / 2) * fontPx,
    left: x - halfW,
    top: y - halfH,
    right: x + halfW,
    bottom: y + halfH,
  };
}

/** Is (x, y) on the stamp, within `radius`? Tiny glyphs get a finger-sized target. */
export function hitsStamp(placed: PlacedStamp, x: number, y: number, radius: number): boolean {
  const minHalf = 8;
  const halfW = Math.max((placed.right - placed.left) / 2, minHalf) + radius;
  const halfH = Math.max((placed.bottom - placed.top) / 2, minHalf) + radius;
  return Math.abs(x - placed.x) <= halfW && Math.abs(y - placed.y) <= halfH;
}

/** The stamp moved by (dx, dy) pixels, re-anchored to the bar its centre lands on. */
export function moveStamp(
  placed: PlacedStamp,
  dx: number,
  dy: number,
  bars: SheetBarBox[]
): InkStamp {
  const x = placed.x + dx;
  const y = placed.y + dy;
  const bar = anchorBar(bars, x, y);
  if (!bar) return placed.stamp;
  return toStamp(x, y, bar, {
    id: placed.stamp.id,
    stamp: placed.stamp.stamp,
    color: placed.stamp.color,
    fontPx: placed.fontPx,
  });
}

// ── Shapes and text ──────────────────────────────────────────────────────────

export const isStroke = (m: InkMark): m is InkStroke =>
  m.tool === "pen" || m.tool === "highlighter";
export const isShape = (m: InkMark): m is InkShape => m.tool === "shape";
export const isText = (m: InkMark): m is InkText => m.tool === "text";

export const SHAPE_KINDS: InkShapeKind[] = ["line", "arrow", "ellipse", "rect"];
export const isShapeKind = (v: unknown): v is InkShapeKind =>
  typeof v === "string" && (SHAPE_KINDS as string[]).includes(v);
/** Shape line widths in pixels, fine to bold */
export const SHAPE_SIZES = [1.5, 2.5, 4] as const;
/** Text sizes as multiples of the score's music font size */
export const TEXT_SIZES = [0.45, 0.6, 0.8] as const;
/** Text annotations use the score's own text font */
export const TEXT_FONT = "Georgia, 'Times New Roman', serif";
/** Rough width of a text character, in ems (for hit-testing without the DOM) */
const CHAR_EM = 0.52;

/** A shape dragged from (x1, y1) to (x2, y2), anchored to `bar`. */
export function toShape(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bar: SheetBarBox,
  opts: { id: string; shape: InkShapeKind; color: InkColor; sizePx: number }
): InkShape {
  return {
    id: opts.id,
    tool: "shape",
    shape: opts.shape,
    color: opts.color,
    bar: bar.index,
    x1: round((x1 - bar.x) / bar.w),
    y1: round((y1 - bar.y) / bar.h),
    x2: round((x2 - bar.x) / bar.w),
    y2: round((y2 - bar.y) / bar.h),
    size: round(opts.sizePx / bar.h),
  };
}

export interface PlacedShape {
  shape: InkShape;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  sizePx: number;
}

export function placeShape(
  shape: InkShape,
  barsByIndex: Map<number, SheetBarBox>
): PlacedShape | null {
  const bar = barsByIndex.get(shape.bar);
  if (!bar) return null;
  return {
    shape,
    x1: bar.x + shape.x1 * bar.w,
    y1: bar.y + shape.y1 * bar.h,
    x2: bar.x + shape.x2 * bar.w,
    y2: bar.y + shape.y2 * bar.h,
    sizePx: shape.size * bar.h,
  };
}

/** The arrowhead of an arrow from (x1, y1) to (x2, y2): its two barbs' ends */
export function arrowHead(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  sizePx: number
): [number, number, number, number] {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const head = Math.min(len * 0.45, 8 + sizePx * 3);
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const spread = 0.5; // radians either side
  const cos = Math.cos(spread);
  const sin = Math.sin(spread);
  return [
    x2 - head * (ux * cos - uy * sin),
    y2 - head * (uy * cos + ux * sin),
    x2 - head * (ux * cos + uy * sin),
    y2 - head * (uy * cos - ux * sin),
  ];
}

/** Did a point (with `radius`) touch the shape's line? */
export function hitsShape(placed: PlacedShape, x: number, y: number, radius: number): boolean {
  const reach = radius + placed.sizePx / 2 + 2;
  const { x1, y1, x2, y2 } = placed;
  const seg = (ax: number, ay: number, bx: number, by: number) =>
    distToSegment(x, y, [ax, ay, 0], [bx, by, 0]) <= reach;
  switch (placed.shape.shape) {
    case "line":
    case "arrow":
      return seg(x1, y1, x2, y2);
    case "rect":
      return (
        seg(x1, y1, x2, y1) || seg(x2, y1, x2, y2) || seg(x2, y2, x1, y2) || seg(x1, y2, x1, y1)
      );
    case "ellipse": {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = Math.abs(x2 - x1) / 2;
      const ry = Math.abs(y2 - y1) / 2;
      if (rx < 1 || ry < 1) return seg(x1, y1, x2, y2);
      // Distance to the outline, measured along the ray from the centre
      const k = Math.hypot((x - cx) / rx, (y - cy) / ry);
      if (k === 0) return Math.min(rx, ry) <= reach;
      const ex = cx + (x - cx) / k;
      const ey = cy + (y - cy) / k;
      return Math.hypot(x - ex, y - ey) <= reach;
    }
  }
}

/** The shape moved by (dx, dy), re-anchored to the bar its first point lands on. */
export function moveShape(
  placed: PlacedShape,
  dx: number,
  dy: number,
  bars: SheetBarBox[]
): InkShape {
  const bar = anchorBar(bars, placed.x1 + dx, placed.y1 + dy);
  if (!bar) return placed.shape;
  return toShape(placed.x1 + dx, placed.y1 + dy, placed.x2 + dx, placed.y2 + dy, bar, {
    id: placed.shape.id,
    shape: placed.shape.shape,
    color: placed.shape.color,
    sizePx: placed.sizePx,
  });
}

/** A text whose left edge and vertical centre are at (x, y), anchored to `bar`. */
export function toText(
  x: number,
  y: number,
  bar: SheetBarBox,
  opts: { id: string; text: string; color: InkColor; fontPx: number }
): InkText {
  return {
    id: opts.id,
    tool: "text",
    text: opts.text,
    color: opts.color,
    bar: bar.index,
    x: round((x - bar.x) / bar.w),
    y: round((y - bar.y) / bar.h),
    size: round(opts.fontPx / bar.h),
  };
}

export interface PlacedText {
  text: InkText;
  /** Left edge, vertical centre */
  x: number;
  y: number;
  fontPx: number;
  /** Estimated width */
  width: number;
}

export function placeText(text: InkText, barsByIndex: Map<number, SheetBarBox>): PlacedText | null {
  const bar = barsByIndex.get(text.bar);
  if (!bar) return null;
  const fontPx = text.size * bar.h;
  return {
    text,
    x: bar.x + text.x * bar.w,
    y: bar.y + text.y * bar.h,
    fontPx,
    width: Math.max(1, text.text.length) * CHAR_EM * fontPx,
  };
}

export function hitsText(placed: PlacedText, x: number, y: number, radius: number): boolean {
  const halfH = Math.max(placed.fontPx * 0.6, 8) + radius;
  return (
    x >= placed.x - radius &&
    x <= placed.x + placed.width + radius &&
    Math.abs(y - placed.y) <= halfH
  );
}

/** The text moved by (dx, dy), re-anchored to the bar its start lands on. */
export function moveText(placed: PlacedText, dx: number, dy: number, bars: SheetBarBox[]): InkText {
  const bar = anchorBar(bars, placed.x + dx, placed.y + dy);
  if (!bar) return placed.text;
  return toText(placed.x + dx, placed.y + dy, bar, {
    id: placed.text.id,
    text: placed.text.text,
    color: placed.text.color,
    fontPx: placed.fontPx,
  });
}
