import { HAS_SERVER } from "./site";

/** Shown when there's no server to convert with: MIDI, MusicXML, ABC and audio are read in the browser */
export const UNREACHABLE =
  "The app's server can't be reached, and it's needed for this. MIDI, MusicXML, ABC and audio files open without it.";

/** Shown on the public link, which has no server */
export const NO_SERVER =
  "Reading a PDF or a photo needs the app's server, which this page doesn't have. Install the app on a computer to use it. MIDI, MusicXML, ABC and audio files open here.";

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
