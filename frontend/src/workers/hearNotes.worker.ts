// Web Worker: listens to a recording with Basic Pitch's model
// (public/basic-pitch), on the graphics chip or on the processor.

import { loadGraphModel } from "@tensorflow/tfjs-converter";
import * as tf from "@tensorflow/tfjs-core";
import { setWasmPaths } from "@tensorflow/tfjs-backend-wasm";
import "@tensorflow/tfjs-backend-webgl";
import plainWasm from "@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm?url";
import simdWasm from "@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-simd.wasm?url";
import {
  EDGE,
  HOP,
  KEPT,
  KEYS,
  LEAD,
  MOMENTS,
  momentsIn,
  toNotes,
  WINDOW,
} from "../utils/heardNotes";
import type { HeardNote } from "../utils/heardRhythm";
import { appFile } from "../utils/site";

export type Chip = "webgl" | "wasm";

export interface HearRequest {
  /** One channel, at the model's rate */
  samples: Float32Array;
  chip: Chip;
}

export type HearAnswer =
  /** 0 to 1; 0 once it's ready to listen */
  { progress: number } | { notes: HeardNote[] } | { error: string };

const MODEL = appFile("basic-pitch/model.json");
/** How surely each key sounds, and how surely it was struck */
const OUTPUTS = ["Identity_1", "Identity_2"];
/** Windows heard at once */
const BATCH = 4;

const answer = (message: HearAnswer) => self.postMessage(message);

async function hear({ samples, chip }: HearRequest): Promise<HeardNote[]> {
  // Threads need a page isolated from others, which this one isn't
  tf.env().set("WASM_HAS_MULTITHREAD_SUPPORT", false);
  // It asks for the one with threads, too, though it's never loaded
  setWasmPaths({
    "tfjs-backend-wasm.wasm": plainWasm,
    "tfjs-backend-wasm-simd.wasm": simdWasm,
    "tfjs-backend-wasm-threaded-simd.wasm": simdWasm,
  });
  if (!(await tf.setBackend(chip))) throw new Error(`No ${chip} here`);
  await tf.ready();
  const model = await loadGraphModel(new URL(MODEL, self.location.origin).href);

  const run = async (batch: Float32Array) => {
    const input = tf.tensor3d(batch, [BATCH, WINDOW, 1]);
    const output = model.execute(input, OUTPUTS) as tf.Tensor[];
    const [sounding, struck] = await Promise.all(output.map((t) => t.data<"float32">()));
    tf.dispose([input, ...output]);
    return { sounding, struck };
  };
  // The graphics chip prepares itself with the first batch, which can take long
  await run(new Float32Array(BATCH * WINDOW));
  answer({ progress: 0 });

  const sound = new Float32Array(LEAD + samples.length);
  sound.set(samples, LEAD);
  const windows = Math.ceil(sound.length / HOP);
  const sounding = new Float32Array(windows * KEPT * KEYS);
  const struck = new Float32Array(windows * KEPT * KEYS);
  for (let first = 0; first < windows; first += BATCH) {
    const inBatch = Math.min(BATCH, windows - first);
    const batch = new Float32Array(BATCH * WINDOW);
    for (let i = 0; i < inBatch; i++) {
      const from = (first + i) * HOP;
      batch.set(sound.subarray(from, from + WINDOW), i * WINDOW);
    }
    const heard = await run(batch);
    for (let i = 0; i < inBatch; i++) {
      const from = (i * MOMENTS + EDGE) * KEYS;
      const to = (first + i) * KEPT * KEYS;
      sounding.set(heard.sounding!.subarray(from, from + KEPT * KEYS), to);
      struck.set(heard.struck!.subarray(from, from + KEPT * KEYS), to);
    }
    answer({ progress: (first + inBatch) / windows });
  }
  return toNotes(sounding, struck, Math.min(windows * KEPT, momentsIn(samples.length)));
}

self.onmessage = ({ data }: MessageEvent<HearRequest>) => {
  hear(data).then(
    (notes) => answer({ notes }),
    (err) => answer({ error: String(err instanceof Error ? err.message : err) })
  );
};
