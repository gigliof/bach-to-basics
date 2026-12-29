/**
 * A falling note as a pen would draw it: a rounded bar with a line that is a
 * little uneven and now thicker, now thinner. The outer edge stays within a
 * pixel of the note's true place, so its start and end still read exactly.
 */

/** Corner points and side points are few enough for the notes to be drawn together */
const CORNER = 5;
const MOST_PER_SIDE = 14;
const SPACING = 6;
/** The size at which the line has its full width; smaller notes get a thinner one */
const FULL_WIDTH = 20;
const FULL_HEIGHT = 34;
const THINNEST = 0.5;
const TURN = Math.PI * 2;

/** The same note always gets the same line */
export function penSeed(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 9973;
  return (h / 9973) * 40;
}

/** The outer and inner edge of the line, each as [x, y, x, y, ...] */
export function penOutline(
  width: number,
  height: number,
  radius: number,
  seed: number
): { outer: number[]; inner: number[] } {
  const r = Math.max(0.5, Math.min(radius, width / 2, height / 2));
  // Each point with the way out from it
  const points: [x: number, y: number, nx: number, ny: number][] = [];
  const side = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => {
    const long = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.min(MOST_PER_SIDE, Math.max(1, Math.round(long / SPACING)));
    for (let i = 0; i < n; i++)
      points.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, nx, ny]);
  };
  const corner = (cx: number, cy: number, from: number) => {
    for (let i = 0; i < CORNER; i++) {
      const t = from + ((i / CORNER) * Math.PI) / 2;
      points.push([cx + r * Math.cos(t), cy + r * Math.sin(t), Math.cos(t), Math.sin(t)]);
    }
  };
  side(r, 0, width - r, 0, 0, -1);
  corner(width - r, r, -Math.PI / 2);
  side(width, r, width, height - r, 1, 0);
  corner(width - r, height - r, 0);
  side(width - r, height, r, height, 0, 1);
  corner(r, height - r, Math.PI / 2);
  side(0, height - r, 0, r, -1, 0);
  corner(r, r, Math.PI);

  const thin = Math.max(THINNEST, Math.min(1, width / FULL_WIDTH, height / FULL_HEIGHT));
  const outer: number[] = [];
  const inner: number[] = [];
  points.forEach(([x, y, nx, ny], i) => {
    const u = (i / points.length) * TURN;
    const stray = (0.55 * Math.sin(3 * u + seed) + 0.4 * Math.sin(7 * u + seed * 2.3)) * thin;
    const line =
      (1.75 + 0.75 * Math.sin(2 * u + seed * 1.7) + 0.35 * Math.sin(5 * u + seed * 0.6)) * thin;
    outer.push(x + nx * stray, y + ny * stray);
    inner.push(x + nx * (stray - line), y + ny * (stray - line));
  });
  return { outer, inner };
}
