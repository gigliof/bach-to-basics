/** A song as a file to keep: its name, its sound, and the download */
import type { MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import { createPlayer } from "../engine/AudioEngine";
import type { Mp3Answer, Mp3Request } from "../workers/mp3.worker";
import type { RenderResult } from "smplr";
import { transposedFileSuffix } from "./exportTranspose";
import { normalizePeak } from "./audioLevel";
import { ornamentsOf } from "./ornaments";
import type { AppSettings } from "../store/settings";

/** Make a string safe for use as a filename: strip path separators, control chars,
 *  and characters disallowed on Windows. Browsers further sanitize on download. */
export function safeFilename(name: string): string {
  return name.replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, "_").slice(0, 200) || "untitled";
}

/** An export's file name (no extension): the title, plus the key when transposed */
export function exportName(doc: MusicDocument, settings: AppSettings): string {
  return safeFilename(
    doc.title +
      (doc.version ? ` (${doc.version})` : "") +
      transposedFileSuffix(doc.keySignature, settings.transposeSemitones, settings.useFlats)
  );
}

/**
 * The song rendered offline with a smplr instrument, in stereo
 * (used by the MP3 and WAV exports).
 */
export async function renderSong(
  doc: MusicDocument,
  { instrument, transposeSemitones: transpose, trillFromAbove }: AppSettings
): Promise<RenderResult> {
  // Lazy-load smplr so this code path doesn't bloat the initial bundle
  // for users who never export.
  const { renderOffline, Scheduler } = await import("smplr");

  // Tail buffer so the final note's release isn't cut off + small lead-in
  // so the first note isn't clipped at sample 0.
  const RENDER_TAIL_SEC = 1.5;
  const RENDER_LEAD_SEC = 0.05;
  // Notes are scheduled in blocks this long, each a little before it starts
  const RENDER_BLOCK_SEC = 10;
  const RENDER_BLOCK_MARGIN_SEC = 1;

  const renderResult = await renderOffline(
    async (ctx) => {
      // === Working around a real bug in smplr's offline rendering ===
      //
      // smplr's default Scheduler uses setInterval to drain queued notes
      // whose `time` is outside its 200ms lookahead window. setInterval
      // callbacks NEVER fire during synchronous OfflineAudioContext
      // rendering, so any note past 200ms would be silently discarded
      // (you'd get a long silent WAV with only the very first beats
      // audible). The README's renderOffline example has the same bug.
      //
      // Workaround: construct our own Scheduler with a huge lookahead
      // (effectively infinite) so EVERY note falls within the synchronous
      // dispatch branch in Scheduler.schedule(). Every smplr instrument
      // takes a `scheduler` option, so the chosen one gets it too.
      const scheduler = Scheduler(ctx, { lookaheadMs: 86_400_000 });
      const player = await createPlayer(instrument, ctx, { scheduler });
      await player.ready;

      // Velocity/duration straight from the doc, in the key it's played in
      // (Transpose), like every export. Tempo and hand volumes are practice
      // settings, so they're left out: the song is rendered as written.
      const ornaments = ornamentsOf(doc, trillFromAbove);
      const startNote = (note: NoteEvent) => {
        const length = note.endSeconds - note.startSeconds;
        const parts = ornaments.get(note.id) ?? [{ midi: note.midi, at: 0 }];
        parts.forEach(({ midi, at }, i) =>
          player.start({
            note: Math.max(0, Math.min(127, midi + transpose)),
            velocity: note.velocity,
            time: RENDER_LEAD_SEC + note.startSeconds + at,
            duration: Math.max(0.05, (parts[i + 1]?.at ?? length) - at),
          })
        );
      };

      // Schedule the notes a block at a time while rendering, not all up
      // front: every note scheduled but not yet played is still processed on
      // each slice of audio, so scheduling them all made the render time grow
      // with the square of the length (a 7-minute piece took ~9 minutes). The
      // render pauses a little before each block to schedule it.
      const blocks: NoteEvent[][] = [];
      for (const note of doc.notes) {
        const i = Math.max(0, Math.floor(note.startSeconds / RENDER_BLOCK_SEC));
        (blocks[i] ??= []).push(note);
      }
      blocks[0]?.forEach(startNote);
      for (let i = 1; i < blocks.length; i++) {
        const block = blocks[i];
        if (!block) continue;
        const at = RENDER_LEAD_SEC + i * RENDER_BLOCK_SEC - RENDER_BLOCK_MARGIN_SEC;
        void ctx.suspend(at).then(() => {
          block.forEach(startNote);
          return ctx.resume();
        });
      }
    },
    {
      sampleRate: 44100,
      channels: 2,
      duration: RENDER_LEAD_SEC + doc.totalDuration + RENDER_TAIL_SEC,
    }
  );

  // Same peak level for every instrument (no clipping, none much quieter)
  const audio = renderResult.audioBuffer;
  normalizePeak(Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c)));

  return renderResult;
}

/** A sound as an MP3 file, written in a worker */
export function writeMp3(audio: AudioBuffer): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/mp3.worker.ts", import.meta.url), {
      type: "module",
    });
    const fail = (why: string) => {
      console.warn("MP3 export:", why);
      worker.terminate();
      reject(new Error("The MP3 couldn't be made. Export it as WAV instead."));
    };
    worker.onmessage = ({ data }: MessageEvent<Mp3Answer>) => {
      if ("error" in data) return fail(data.error);
      worker.terminate();
      resolve(new Blob(data.mp3, { type: "audio/mpeg" }));
    };
    worker.onerror = (e) => {
      e.preventDefault();
      fail(e.message);
    };
    const channels = Array.from({ length: audio.numberOfChannels }, (_, c) =>
      audio.getChannelData(c)
    );
    worker.postMessage({ channels, sampleRate: audio.sampleRate } satisfies Mp3Request);
  });
}

/** Create an anchor, click it to trigger a download, then revoke the object URL. */
export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Defer revoke - some browsers race the download otherwise.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
