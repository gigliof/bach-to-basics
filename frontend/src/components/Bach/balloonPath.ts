/**
 * The outline of a speech balloon as a pen would draw it: a little uneven, now
 * thicker and now thinner, and running on past where it began. Always the same
 * for the same size, so it doesn't shiver when the screen is drawn again.
 */
export type Tail = "left" | "up";
type Point = [x: number, y: number];

const SEED = 3;
const LINE = 4.4;
/** Where the pen starts, at the top right (an angle; y grows downwards) */
const START = -1.05;
const TURN = Math.PI * 2;
const STEP = 0.02;

/** 0 to a whole turn, by chance but always the same for the same `i` */
function phase(i: number): number {
  const v = Math.sin(SEED * 127.1 + i * 311.7) * 43758.5;
  return (v - Math.floor(v)) * TURN;
}

/** How far the hand strays from the shape it means to draw, in px */
const stray = (t: number, o: number) =>
  3.6 * Math.sin(2 * t + phase(o)) +
  2.6 * Math.sin(3 * t + phase(o + 1)) +
  1.8 * Math.sin(5 * t + phase(o + 2)) +
  1.1 * Math.sin(9 * t + phase(o + 3)) +
  0.55 * Math.sin(19 * t + phase(o + 4)) +
  0.35 * Math.sin(37 * t + phase(o + 5));

const closed = (points: Point[]) =>
  `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`;

/** The paper and the pen line around a box `width` by `height`, as SVG paths */
export function balloonPaths(
  width: number,
  height: number,
  tail: Tail
): { paper: string; ink: string } {
  const at = (t: number): Point => {
    const round = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / 3.4);
    const c = Math.cos(t);
    return [
      width / 2 + (width / 2 + 20) * round(c) + stray(t, 0),
      height / 2 + (height / 2 + 12) * round(Math.sin(t)) + stray(t, 10) + c * 3.5,
    ];
  };

  // The tail leaves the outline at `from` and is back on it at `to`
  const [from, to] = tail === "left" ? [2.72, 3.02] : [4.5, 4.72];
  const a = at(from);
  const b = at(to);
  const tip: Point = tail === "left" ? [-62, height - 18] : [width / 2 - 4, -36];
  const bends: [Point, Point] =
    tail === "left"
      ? [
          [-14, a[1] + 14],
          [-16, tip[1] - 22],
        ]
      : [
          [a[0] + 2, -24],
          [b[0] - 2, -22],
        ];

  const line: Point[] = [];
  const curve = (p: Point, bend: Point, q: Point) => {
    for (let i = 1; i <= 16; i++) {
      const u = i / 16;
      const v = 1 - u;
      line.push([
        v * v * p[0] + 2 * u * v * bend[0] + u * u * q[0] + Math.sin(u * 9 + SEED) * 0.7,
        v * v * p[1] + 2 * u * v * bend[1] + u * u * q[1] + Math.cos(u * 8 + SEED) * 0.7,
      ]);
    }
  };
  for (let t = START; t < from; t += STEP) line.push(at(t));
  curve(a, bends[0], tip);
  const tipIndex = line.length - 1;
  curve(tip, bends[1], b);
  for (let t = to + STEP / 2; t < START + TURN; t += STEP) line.push(at(t));
  const paper = closed(line);

  // Past the start, and a little away from it
  for (let i = 1; i <= 7; i++) {
    const [x, y] = at(START + i * STEP);
    line.push([x, y - 1 - i * 0.75]);
  }
  const left: Point[] = [];
  const right: Point[] = [];
  const last = line.length - 1;
  line.forEach(([x, y], i) => {
    const before = line[Math.max(0, i - 2)]!;
    const after = line[Math.min(last, i + 2)]!;
    const dx = after[0] - before[0];
    const dy = after[1] - before[1];
    const long = Math.hypot(dx, dy) || 1;
    const u = i / line.length;
    const ends = Math.min(1, 0.18 + i / 12, 0.12 + (last - i) / 16);
    const atTip = Math.min(1, 0.45 + Math.abs(i - tipIndex) / 14);
    const press =
      0.78 +
      0.3 * Math.sin(u * 11 + phase(20)) +
      0.16 * Math.sin(u * 29 + phase(21)) +
      0.07 * Math.sin(u * 83 + phase(22));
    const half = (LINE / 2) * ends * atTip * press;
    left.push([x - (dy / long) * half, y + (dx / long) * half]);
    right.push([x + (dy / long) * half, y - (dx / long) * half]);
  });
  return { paper, ink: closed([...left, ...right.reverse()]) };
}
