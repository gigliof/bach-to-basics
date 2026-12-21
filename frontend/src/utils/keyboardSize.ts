/**
 * Keyboard height from its width, with real-piano proportions: a white key is
 * about 6.4x as long as it is wide (52 white keys across). Capped at 160 px
 * (laptop size) and never below 96 px, so a narrow screen (iPad portrait)
 * doesn't get tall, thin keys.
 */
export function keyboardHeightFor(width: number): number {
  return Math.round(Math.min(160, Math.max(96, (width / 52) * 6.4)));
}

/**
 * Height of the keyboard with hands on it: the keys closer (about four octaves
 * in view) and the hands in front of them, within a share of the window that
 * leaves the notes above readable.
 */
export function handsKeyboardHeightFor(
  width: number,
  windowHeight: number,
  layout: "falling" | "sheet" | "piano" | "all"
): number {
  const share = layout === "falling" ? 0.44 : layout === "piano" ? 0.55 : 0.36;
  return Math.round(Math.max(150, Math.min(width * 0.4, windowHeight * share)));
}
