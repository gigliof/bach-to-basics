/**
 * An audio file as notes, heard here in the browser: nothing leaves the device.
 *
 * The graphics chip is by far the quickest (some 2 s for a minute of music on an
 * iPad, against a minute on its processor), but it can take 20 s to prepare, and
 * in some browsers it never answers. So when it has been silent for a while the
 * processor starts as well, and whoever finishes first has the notes.
 */
import { Midi } from "@tonejs/midi";
import type { Chip, HearAnswer, HearRequest } from "../workers/hearNotes.worker";
import { RATE } from "../utils/heardNotes";
import type { HeardNote } from "../utils/heardRhythm";

/** Silent for this long, the graphics chip gets company */
const SILENT_MS = 8000;
/** And if the processor couldn't do it, this is how long it may still take */
const LAST_CHANCE_MS = 60_000;

/** The sound of an audio file: one channel, at the model's rate */
async function soundOf(file: File): Promise<Float32Array> {
  const bytes = await file.arrayBuffer();
  let audio: AudioBuffer;
  try {
    audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
  } catch {
    throw new Error("This browser can't open this recording. Save it as MP3 or WAV and try again.");
  }
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
    audio.getChannelData(i)
  );
  if (channels.length === 1) return channels[0]!;
  return channels[0]!.map((_, i) => channels.reduce((sum, c) => sum + c[i]!, 0) / channels.length);
}

export function hearNotes(
  samples: Float32Array,
  onProgress: (progress: number) => void,
  startWorker = () =>
    new Worker(new URL("../workers/hearNotes.worker.ts", import.meta.url), { type: "module" })
): Promise<HeardNote[]> {
  const workers = new Map<Chip, Worker>();
  let silent: ReturnType<typeof setTimeout> | undefined;
  let furthest = -1;

  return new Promise<HeardNote[]>((resolve, reject) => {
    const failed = new Set<Chip>();
    const start = (chip: Chip) => {
      if (workers.has(chip)) return;
      const worker = startWorker();
      workers.set(chip, worker);
      const fail = (why: string) => {
        console.warn(`Listening with ${chip}: ${why}`);
        failed.add(chip);
        worker.terminate();
        if (failed.size === 2) giveUp();
        else if (chip === "webgl") start("wasm");
        else waitForAnswer();
      };
      worker.onmessage = ({ data }: MessageEvent<HearAnswer>) => {
        if (chip === "webgl") waitForAnswer();
        if ("notes" in data) resolve(data.notes);
        else if ("error" in data) fail(data.error);
        else if (data.progress > furthest) onProgress((furthest = data.progress));
      };
      worker.onerror = (e) => {
        e.preventDefault();
        fail(e.message);
      };
      worker.postMessage({ samples, chip } satisfies HearRequest);
    };
    const giveUp = () =>
      reject(
        new Error(
          navigator.onLine === false
            ? "Listening needs a connection the first time. Check yours and try again."
            : "Couldn't listen to this recording."
        )
      );
    /** For the graphics chip */
    const waitForAnswer = () => {
      clearTimeout(silent);
      silent = failed.has("wasm")
        ? setTimeout(giveUp, LAST_CHANCE_MS)
        : setTimeout(() => start("wasm"), SILENT_MS);
    };
    waitForAnswer();
    start("webgl");
  }).finally(() => {
    clearTimeout(silent);
    workers.forEach((worker) => worker.terminate());
  });
}

/** A MIDI file with the notes, to open like any other */
export function midiOf(notes: HeardNote[]): ArrayBuffer {
  const midi = new Midi();
  const track = midi.addTrack();
  for (const { midi: key, start, end, velocity } of notes)
    track.addNote({ midi: key, time: start, duration: end - start, velocity: velocity / 127 });
  return new Uint8Array(midi.toArray()).buffer;
}

/** The MIDI file of a recording. `onProgress` gets 0 to 1, from when it starts to listen */
export async function recordingToMidi(
  file: File,
  onProgress: (progress: number) => void
): Promise<ArrayBuffer> {
  return midiOf(await hearNotes(await soundOf(file), onProgress));
}
