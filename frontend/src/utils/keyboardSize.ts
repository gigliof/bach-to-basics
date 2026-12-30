/**
 * Keyboard height from its width, with real-piano proportions: a white key is
 * about 6.4x as long as it is wide (52 white keys across). Capped at 160 px
 * (laptop size) and never below 96 px, so a narrow screen (iPad portrait)
 * doesn't get tall, thin keys.
 */
export function keyboardHeightFor(width: number): number {
  return Math.round(Math.min(160, Math.max(96, (width / 52) * 6.4)));
}

/** Narrower than this, hands on the whole keyboard would be too small to read */
export const WHOLE_KEYBOARD_WIDTH = 700;
/** A window this low is a phone on its side: the keyboard leaves the music its room */
export const LOW_WINDOW = 500;
/** Height over width: a key is 6.4 times as long as wide, and 30% more for the hands */
const HANDS_ON_ALL_KEYS = (6.4 / 52) * 1.3;

/**
 * Height of the keyboard with hands on it, within a share of the window that
 * leaves the notes above readable: all the keys with their real proportions
 * and the fingers coming in from below, or, on a phone, the keys closer (about
 * four octaves in view) with the whole hands in front of them. A phone on its
 * side has little height: all the keys again, lower.
 */
export function handsKeyboardHeightFor(
  width: number,
  windowHeight: number,
  layout: "falling" | "sheet" | "all"
): number {
  if (windowHeight <= LOW_WINDOW)
    return Math.round(Math.min(width * HANDS_ON_ALL_KEYS, Math.max(80, windowHeight * 0.25)));
  const share = layout === "falling" ? 0.44 : 0.36;
  const wanted = width < WHOLE_KEYBOARD_WIDTH ? 0.4 : HANDS_ON_ALL_KEYS;
  return Math.round(
    Math.max(
      width < WHOLE_KEYBOARD_WIDTH ? 150 : 96,
      Math.min(width * wanted, windowHeight * share)
    )
  );
}
