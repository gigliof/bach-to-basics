/** The written notes over a take: dashed outlines, so what was played shows through. */
import type * as PIXI from "pixi.js";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DASH = 5;
const GAP = 4;
/** More than this down one side is a very long note: longer dashes do */
const MOST_DASHES = 60;

/** One note's outline, its dashes starting at the corners */
export function drawWritten(g: PIXI.Graphics, { x, y, w, h }: Box, dark: boolean) {
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const long = Math.hypot(x1 - x0, y1 - y0);
    const dashes = Math.min(MOST_DASHES, Math.max(1, Math.round((long + GAP) / (DASH + GAP))));
    const dash = (long + GAP) / dashes - GAP;
    const at = (d: number): [number, number] => [
      x0 + ((x1 - x0) * d) / long,
      y0 + ((y1 - y0) * d) / long,
    ];
    for (let i = 0; i < dashes; i++) {
      const from = i * (dash + GAP);
      g.moveTo(...at(from)).lineTo(...at(from + dash));
    }
  };
  line(x, y, x + w, y);
  line(x, y + h, x + w, y + h);
  line(x, y, x, y + h);
  line(x + w, y, x + w, y + h);
  g.stroke({ width: 1.5, color: dark ? 0xe2e8f0 : 0x0f172a, alpha: 0.65 });
}
