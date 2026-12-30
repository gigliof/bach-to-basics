import { HAS_SERVER } from "./site";

/** Shown when there's no server to convert with: MIDI, MusicXML, ABC and audio are read in the browser */
export const UNREACHABLE =
  "The app's server can't be reached, and it's needed for this. MIDI, MusicXML, ABC and audio files open without it.";

/** Where to go from a page without a server */
const INSTALL = "The app installed on a computer, with Docker or run from its code,";

/** Shown on the public link, which has no server */
export const NO_SERVER = `This page can't read a PDF or a photo. ${INSTALL} can.`;

/** Shown for a MIDI file that couldn't be written down in the browser, when the server wasn't there to try */
export const UNUSUAL_MIDI = HAS_SERVER
  ? "This MIDI file is too unusual to write down here, and the app's server, which may manage, can't be reached. The falling notes work without it."
  : `This MIDI file is too unusual to write down on this page. ${INSTALL} may manage it. The falling notes work here too.`;

/** Shown for a score whose notes couldn't be worked out in the browser, nor by the server */
export const UNUSUAL_SCORE = HAS_SERVER
  ? "Couldn't work out the notes of this score: it can be read, but not played. If the app's server isn't running, it may manage."
  : `This score is too unusual to play on this page: it can only be read. ${INSTALL} may manage it.`;

/** Whether installing the app, or its server, would help */
export const installingHelps = (message: string) =>
  [UNREACHABLE, NO_SERVER, UNUSUAL_MIDI, UNUSUAL_SCORE].includes(message);

/**
 * Ask the app's server to convert something. A failure throws an error worded
 * for the user: the server's own explanation, if it gave one.
 */
export async function askServer(url: string, init: RequestInit): Promise<Response> {
  if (!HAS_SERVER) throw new Error(UNREACHABLE);
  const res = await fetch(url, init).catch(() => {
    throw new Error(UNREACHABLE);
  });
  if (res.ok) return res;
  const { detail } = (await res.json().catch(() => ({}))) as { detail?: unknown };
  if (typeof detail === "string") throw new Error(detail);
  // What a proxy answers when nothing is running behind it
  if (res.status === 502 || res.status === 503) throw new Error(UNREACHABLE);
  throw new Error(`Server error ${res.status}`);
}
