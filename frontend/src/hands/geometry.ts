/**
 * A real-size piano keyboard, in metres: x runs along the keys (0 at the left
 * edge of A0), y up from the top of the white keys, z toward the player from
 * the front edge of the keys.
 */
import { isBlackKey } from "@bach-to-basics/shared";

/** Width of a white key */
export const KEY = 0.0235;
export const KEY_LENGTH = 0.15;
export const BLACK_LENGTH = 0.095;
/** How far a black key stands above the white ones */
export const BLACK_HEIGHT = 0.0115;
/** How far the front of a key goes down */
export const DIP = 0.0095;
export const WHITE_KEYS = 52;
export const MIDI_MIN = 21;
export const MIDI_MAX = 108;

const centres = new Map<number, number>();
{
  let white = 0;
  for (let midi = MIDI_MIN; midi <= MIDI_MAX; midi++) {
    if (isBlackKey(midi)) centres.set(midi, white);
    else centres.set(midi, white++ + 0.5);
  }
}

/** Centre of a key, in white keys from the left edge of A0 */
export function keyCentre(midi: number): number {
  return centres.get(Math.max(MIDI_MIN, Math.min(MIDI_MAX, midi)))!;
}

/** Centre of a key, in metres */
export const keyX = (midi: number) => keyCentre(midi) * KEY;

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Ease from 0 to 1 with no sudden start or stop */
export function smooth(u: number): number {
  const x = clamp(u, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/** Up and down again as `u` goes from 0 to 1 */
export const bump = (u: number) => Math.sin(Math.PI * clamp(u, 0, 1));
