/** What a file someone opens may hold, whoever made it */

const DAMAGED = "This file couldn't be read: it may be damaged.";

/** A score's text: UTF-8, or UTF-16 as some older programs save it */
export function scoreText(bytes: ArrayBuffer): string {
  const [a, b] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  const encoding =
    a === 0xff && b === 0xfe ? "utf-16le" : a === 0xfe && b === 0xff ? "utf-16be" : "utf-8";
  return new TextDecoder(encoding).decode(bytes);
}

/** More bars than any piece has: drawing them would freeze the app */
const MAX_BARS = 5000;
const MAX_BEATS = 99;
const MAX_REPEATS = 50;

/**
 * The score with its absurd numbers brought down: a bar of a billion beats, or
 * one repeated a million times, would keep the sheet music from ever finishing.
 */
export function tameScore(xml: string): string {
  let bars = 0;
  for (const m of xml.matchAll(/<part(?=[\s>])|<measure(?=[\s>])/g)) {
    bars = m[0] === "<part" ? 0 : bars + 1;
    if (bars > MAX_BARS) throw new Error(`This score is too long: over ${MAX_BARS} bars.`);
  }
  const atMost = (max: number) => (number: string) => (Number(number) > max ? String(max) : number);
  return xml
    .replace(/<beats>[^<]*/g, (beats) => beats.replace(/\d+/g, atMost(MAX_BEATS)))
    .replace(/(<repeat\b[^>]*\btimes=["'])(\d+)/g, (_, before: string, times: string) =>
      before.concat(atMost(MAX_REPEATS)(times))
    );
}

/** What to say when a file can't be opened: our own messages, not the browser's */
export function openError(err: unknown): string {
  const message = (err instanceof Error ? err.message : String(err)).replace(/^Error: /, "");
  const internal = err instanceof Error && err.name !== "Error";
  return internal || /^\w*(Error|Exception):|^Bad MIDI file/.test(message) || !message
    ? DAMAGED
    : message;
}
