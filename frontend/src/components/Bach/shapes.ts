/** The colours and shapes that all drawings of Bach share */

/** His lines stay near black in the dark too: he's a drawing, not a control */
export const INK = "#23202b";
export const WIG = "#f7f4ee";
export const COAT = "#b3a4e4";
export const SKIN = "#f6d3bb";
export const MOUTH = "#c9727a";

export const CURLS: [x: number, y: number, r: number][] = [
  [18, 72, 9],
  [82, 72, 9],
  [16, 56, 10],
  [84, 56, 10],
  [19, 39, 10],
  [81, 39, 10],
];

/** Curves given point by point, which the pen draws the quickest */
export const curve = (n: number, at: (t: number) => [x: number, y: number]) =>
  `M${Array.from({ length: n + 1 }, (_, i) =>
    at(i / n)
      .map((v) => v.toFixed(2))
      .join(" ")
  ).join("L")}`;

export const circle = (x: number, y: number, r: number) =>
  curve(Math.max(24, Math.round(r * 9)), (t) => [
    x - r * Math.cos(t * Math.PI * 2),
    y - r * Math.sin(t * Math.PI * 2),
  ]) + "z";

/** The hair of a curl, wound up from its rim to its middle; the two sides mirror each other */
export const spiral = (x: number, y: number, r: number) =>
  curve(56, (t) => {
    const angle = (x < 50 ? 1 : -1) * t * Math.PI * 3.1 + 1.9;
    const far = r * (0.82 - 0.68 * t);
    return [x + Math.cos(angle) * far, y + Math.sin(angle) * far];
  });

/** A star of four points around (0, 0) */
export const star = (s: number) =>
  `M0 ${-s}q${s * 0.18} ${s * 0.82} ${s} ${s}q${-s * 0.82} ${s * 0.18} ${-s} ${s}q${-s * 0.18} ${-s * 0.82} ${-s} ${-s}q${s * 0.82} ${-s * 0.18} ${s} ${-s}z`;
