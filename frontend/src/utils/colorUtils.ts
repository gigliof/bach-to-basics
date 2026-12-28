/**
 * Shared color utility functions used by the PIXI renderers.
 */

/**
 * Multiply each RGB channel of a packed hex color by factor f, clamped to 255.
 * Used to generate lighter/darker variants of palette colors.
 */
export function lighten(hex: number, f: number): number {
  return (
    (Math.min(255, Math.round(((hex >> 16) & 0xff) * f)) << 16) |
    (Math.min(255, Math.round(((hex >> 8) & 0xff) * f)) << 8) |
    Math.min(255, Math.round((hex & 0xff) * f))
  );
}

/**
 * Convert a CSS hex color string ("#rrggbb") to a packed numeric color.
 */
export function hexToNum(hex: string): number {
  return parseInt(hex.replace("#", ""), 16);
}

/**
 * Mix each channel of c1 toward c2 by t (0: c1, 1: c2). Unlike lighten(), it
 * never turns a light colour into pure white.
 */
export function mixColor(c1: number, c2: number, t: number): number {
  const channel = (shift: number) => {
    const from = (c1 >> shift) & 0xff;
    const to = (c2 >> shift) & 0xff;
    return Math.round(from + (to - from) * t) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}
