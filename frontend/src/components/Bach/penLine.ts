/**
 * A line as a pen would draw it: a little uneven, now thicker and now thinner,
 * thin at its ends, and around a shape running on past where it began. Always
 * the same for the same line, so it doesn't shiver when it's drawn again.
 */
export type Point = [x: number, y: number];

/** Between the points of a line, in the drawing's units (Bach is 100 wide) */
const STEP = 0.7;
/** With more corners than this, a path is a curve given point by point, about STEP apart */
const MANY = 20;

/** Numbers from 0 to 1, by chance but always the same for the same line */
function chances(line: string): () => number {
  let v = 7;
  for (let i = 0; i < line.length; i++) v = (v * 31 + line.charCodeAt(i)) % 2147483647;
  v ||= 7;
  return () => (v = (v * 16807) % 2147483647) / 2147483647;
}

/** Wanders between -1 and 1, turning about every `step` */
function wander(chance: () => number, step: number, length: number): (at: number) => number {
  const values = Array.from({ length: Math.ceil(length / step) + 2 }, () => chance() * 2 - 1);
  return (at) => {
    const i = Math.floor(at / step);
    const t = at / step - i;
    const ease = t * t * (3 - 2 * t);
    return values[i]! * (1 - ease) + values[i + 1]! * ease;
  };
}

const path = (points: Point[], end: string) =>
  `M${points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L")}${end}`;

/** The hand strays from the face it means to draw, but takes all of it along */
export const stray = ([x, y]: Point): Point => [
  x + 0.45 * (Math.sin(y / 17 + 0.6) + 0.6 * Math.sin(x / 11 + y / 23)),
  y + 0.45 * (Math.sin(x / 19 + 1.1) + 0.5 * Math.sin(y / 9 + x / 31)),
];

/** The ink of a line through `points`, `width` wide on the whole, as the outline of an SVG path */
export function penLine(points: Point[], closed: boolean, width: number): string {
  const chance = chances(`${points[0]}${points.length}`);
  let long = 0;
  for (let i = 1; i < points.length; i++)
    long += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  const step = long / (points.length - 1);

  let line = points;
  if (closed) {
    // Once around from anywhere, and a little further
    const n = points.length - 1;
    const start = Math.floor(chance() * n);
    const past = Math.round(Math.min(5, long * 0.12) / step);
    line = Array.from({ length: n + past + 1 }, (_, i) => points[(start + i) % n]!);
  }
  const last = line.length - 1;
  const total = last * step;
  const drift = closed ? (chance() < 0.5 ? -0.5 : 0.5) : 0;
  const sway = wander(chance, 11, total);
  const shake = wander(chance, 2.6, total);
  const press = wander(chance, 9, total);
  // Short lines (an eye, the mouth) keep their shape
  const loose = Math.min(1, long / 16);

  const left: Point[] = [];
  const right: Point[] = [];
  line.forEach(([x, y], i) => {
    const before = line[Math.max(0, i - 1)]!;
    const after = line[Math.min(last, i + 1)]!;
    const dx = after[0] - before[0];
    const dy = after[1] - before[1];
    const d = Math.hypot(dx, dy) || 1;
    const at = i * step;
    const off = loose * (0.35 * sway(at) + 0.07 * shake(at)) + drift * (at / total);
    const ends = Math.min(1, 0.3 + (0.7 * Math.min(at, total - at)) / Math.min(6, total / 2.5));
    const half = (width * 1.08 * (1 + 0.38 * press(at)) * ends) / 2;
    left.push([x - (dy / d) * (off + half), y + (dx / d) * (off + half)]);
    right.push([x - (dy / d) * (off - half), y + (dx / d) * (off - half)]);
  });
  return path([...left, ...right.reverse()], "Z");
}

/** The points along an SVG path, one list for each of its lines (they start with a capital M) */
function pointsOf(d: string): Point[][] {
  const probe = document.createElementNS("http://www.w3.org/2000/svg", "path");
  return (d.match(/M[^M]+/g) ?? []).map((line) => {
    // Already points: asking the browser for them is slow
    if (/^M[^a-zA-Z]+(L[^a-zA-Z]+)+z?$/.test(line) && line.split("L").length > MANY)
      return line
        .slice(1)
        .replace("z", "")
        .split("L")
        .map((p) => p.split(" ").map(Number) as Point);
    probe.setAttribute("d", line);
    const long = probe.getTotalLength();
    const n = Math.max(8, Math.ceil(long / STEP));
    return Array.from({ length: n + 1 }, (_, i) => {
      const { x, y } = probe.getPointAtLength((long * i) / n);
      return [x, y];
    });
  });
}

const drawn = new Map<string, { shape: string; ink: string }>();

/** An SVG path drawn with the pen: the shape to colour in, and the ink around it */
export function drawWithPen(d: string, width: number, still: boolean) {
  const key = `${still} ${width} ${d}`;
  let made = drawn.get(key);
  if (!made) {
    const closed = /z\s*$/i.test(d);
    const lines = pointsOf(d).map((points) => (still ? points : points.map(stray)));
    made = {
      shape: closed ? lines.map((points) => path(points, "Z")).join("") : "",
      ink: lines.map((points) => penLine(points, closed, width)).join(""),
    };
    drawn.set(key, made);
  }
  return made;
}
