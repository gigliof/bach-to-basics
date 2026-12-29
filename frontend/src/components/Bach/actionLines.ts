/** A comic's action lines: wedges from all around, pointing at the middle of a 640 x 640 box */
export function actionLines(): string {
  const chance = (i: number, n: number) => {
    const v = Math.sin(i * 91.7 + n * 37.3) * 9999;
    return v - Math.floor(v);
  };
  const at = (r: number, angle: number) =>
    `${(320 + r * Math.cos(angle)).toFixed(1)} ${(320 + r * 0.8 * Math.sin(angle)).toFixed(1)}`;
  return Array.from({ length: 40 }, (_, i) => {
    const angle = ((i + chance(i, 1) * 0.6) * Math.PI) / 20;
    const wide = 0.012 + 0.022 * chance(i, 2);
    const from = 112 + 34 * chance(i, 3);
    return `M${at(from, angle)}L${at(420, angle - wide)}L${at(420, angle + wide)}Z`;
  }).join("");
}
