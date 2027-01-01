/**
 * A short label for a MIDI device: drops the generic words systems append to
 * the end of port names ("FP-90X MIDI 1 Bluetooth" -> "FP-90X"). Only trailing
 * words are dropped, so names like "USB MIDI Interface" stay as they are; if
 * nothing would be left, the original name is kept.
 */
const GENERIC = /^(midi|bluetooth|ble|usb|port|in|out|input|output|\d+|[-–:()])$/i;

export function shortDeviceName(name: string): string {
  const words = name.trim().split(/\s+/);
  while (words.length > 1 && GENERIC.test(words[words.length - 1]!)) words.pop();
  const short = words.join(" ");
  return short && !GENERIC.test(short) ? short : name.trim();
}
