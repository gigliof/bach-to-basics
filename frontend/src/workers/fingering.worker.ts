// Web Worker: finger numbers for a song (a fraction of a second, even for a long one).

import type { NoteEvent } from "@bach-to-basics/shared";
import { fingerSong } from "../hands/fingering";

self.onmessage = (e: MessageEvent<{ notes: NoteEvent[] }>) => {
  self.postMessage({ notes: fingerSong(e.data.notes) });
};
