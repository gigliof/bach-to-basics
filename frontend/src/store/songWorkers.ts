/** The slow work on a song, done beside the app so it never stalls */
import type { MusicDocument, NoteEvent } from "@bach-to-basics/shared";

/** `sheet`: what to write its sheet music from, if there's none (midi.worker.ts) */
export function parseMidiInWorker(
  buffer: ArrayBuffer,
  id: string,
  title: string,
  sheet?: "file" | "recording"
): Promise<MusicDocument> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/midi.worker.ts", import.meta.url), {
      type: "module",
    });

    // M3 - kill the worker if it hangs (e.g. malformed MIDI, infinite loop)
    const timeout = setTimeout(() => {
      worker.terminate();
      reject(new Error("MIDI parsing timed out"));
    }, 30_000);

    worker.onmessage = (e) => {
      clearTimeout(timeout);
      worker.terminate();
      if (e.data.ok) resolve(e.data.doc as MusicDocument);
      else reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      clearTimeout(timeout);
      worker.terminate();
      reject(e);
    };
    worker.postMessage({ buffer, id, title, sheet }, [buffer]);
  });
}

/** `notes` with a finger on each (hands/fingering.ts) */
export function fingerSongInWorker(notes: NoteEvent[]): Promise<NoteEvent[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/fingering.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (e: MessageEvent<{ notes: NoteEvent[] }>) => {
      worker.terminate();
      resolve(e.data.notes);
    };
    worker.onerror = (e) => {
      e.preventDefault();
      worker.terminate();
      reject(new Error("Finger numbers couldn't be generated."));
    };
    worker.postMessage({ notes });
  });
}
