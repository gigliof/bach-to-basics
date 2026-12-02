/**
 * What to tell someone whose browser has no Web MIDI, for their system: on an
 * iPad it takes a Web MIDI browser app, elsewhere a Chromium browser.
 */
export type MidiPlatform = "ipad" | "mac" | "windows" | "android" | "other";

export function midiPlatform(
  ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent,
  touchPoints: number = typeof navigator === "undefined" ? 0 : navigator.maxTouchPoints
): MidiPlatform {
  // iPadOS reports itself as a Mac; touch support gives it away
  if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return "ipad";
  if (/Android/.test(ua)) return "android";
  if (/Macintosh|Mac OS X/.test(ua)) return "mac";
  if (/Windows/.test(ua)) return "windows";
  return "other";
}

/** Why there's no MIDI at all, when the browser has no Web MIDI */
export function noWebMidiHelp(platform: MidiPlatform = midiPlatform()): string {
  return platform === "ipad"
    ? "This browser has no Web MIDI. To play along on a MIDI keyboard, open the app in MIDIWeb Browser or Web MIDI Browser (App Store)."
    : "This browser has no Web MIDI. Use Chrome, Edge, Brave or Arc to play along on a MIDI keyboard.";
}
