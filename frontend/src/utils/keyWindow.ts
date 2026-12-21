/**
 * The part of the keyboard in view, in white keys from A0. Normally all 52;
 * with the hands on, the keyboard is closer and follows them, and the falling
 * notes have to stay over their keys.
 */
export interface KeyWindow {
  left: number;
  span: number;
}

export const ALL_KEYS: KeyWindow = { left: 0, span: 52 };

type Follow = (seconds: number) => KeyWindow;
let follow: Follow | null = null;
const listeners = new Set<() => void>();

/** What's in view at a moment of the song */
export const keyWindowAt = (seconds: number): KeyWindow => follow?.(seconds) ?? ALL_KEYS;

/** Set by whatever shows only a part of the keyboard; null for all of it */
export function setKeyWindow(next: Follow | null) {
  follow = next;
  for (const l of listeners) l();
}

/** Called when the window is replaced (not as it moves). Returns the unsubscribe. */
export function onKeyWindowChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** `span` white keys around `middle`, without looking past either end of the piano */
export function windowAround(middle: number, span: number): KeyWindow {
  const wide = Math.min(ALL_KEYS.span, span);
  return { left: Math.max(0, Math.min(ALL_KEYS.span - wide, middle - wide / 2)), span: wide };
}
