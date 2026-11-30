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
import type { InkColor, InkStroke, InkTool } from "@bach-to-basics/shared";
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
  red: { pen: "#dc2626", highlighter: "#f87171" },
  blue: { pen: "#2563eb", highlighter: "#60a5fa" },
  green: { pen: "#16a34a", highlighter: "#4ade80" },
  yellow: { pen: "#ca8a04", highlighter: "#facc15" },
  pink: { pen: "#db2777", highlighter: "#f472b6" },
};

/** CSS colour of a stroke. "ink" is the score's own notation colour. */
export function inkCss(color: InkColor, tool: InkTool, notation: string): string {
  if (color === "ink") return notation;
  return COLOR_HEX[color][tool];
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
      bar.x + stroke.points[i] * bar.w,
      bar.y + stroke.points[i + 1] * bar.h,
      stroke.points[i + 2],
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
  let d = `M${outline[0][0].toFixed(1)},${outline[0][1].toFixed(1)}Q`;
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % outline.length];
    d += `${x0.toFixed(1)},${y0.toFixed(1)} ${((x0 + x1) / 2).toFixed(1)},${((y0 + y1) / 2).toFixed(1)} `;
  }
  return d + "Z";
}

/** Did a point (with the eraser's radius) touch this stroke? */
export function hitsStroke(placed: PlacedStroke, x: number, y: number, radius: number): boolean {
  const reach = radius + placed.sizePx / 2;
  const pts = placed.points;
  if (pts.length === 1) return Math.hypot(pts[0][0] - x, pts[0][1] - y) <= reach;
  for (let i = 0; i + 1 < pts.length; i++) {
    if (distToSegment(x, y, pts[i], pts[i + 1]) <= reach) return true;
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
