/**
 * Keyboard height from its width, with real-piano proportions: a white key is
 * about 6.4x as long as it is wide (52 white keys across). Capped at 160 px
 * (laptop size) and never below 96 px, so a narrow screen (iPad portrait)
 * doesn't get tall, thin keys.
 */
export function keyboardHeightFor(width: number): number {
  return Math.round(Math.min(160, Math.max(96, (width / 52) * 6.4)));
}
