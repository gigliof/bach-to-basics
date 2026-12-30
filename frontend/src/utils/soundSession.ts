/** Not in TypeScript's own list yet, nor in every browser */
type SoundSession = { type: "auto" | "playback" };

/**
 * What the page's sound is for. An iPhone takes a page's notes for a ringtone
 * and mutes them with its silent switch, unless they're "playback", as music
 * and videos are. "auto" is for listening too: playback leaves no microphone.
 */
export function soundIsFor(use: SoundSession["type"]) {
  const session = (navigator as Navigator & { audioSession?: SoundSession }).audioSession;
  if (session && session.type !== use) session.type = use;
}
