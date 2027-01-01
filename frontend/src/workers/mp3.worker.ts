// Web Worker: writes a sound as an MP3 file, with LAME.

import { createEncoder } from "wasm-media-encoders";
import wasm from "wasm-media-encoders/wasm/mp3?url";

export interface Mp3Request {
  /** One for each side, from -1 to 1 */
  channels: Float32Array[];
  sampleRate: number;
}

export type Mp3Answer = { mp3: Uint8Array<ArrayBuffer>[] } | { error: string };

/** The same all along, so that players know its length: kbit/s */
const BITRATE = 192;

async function encode({ channels, sampleRate }: Mp3Request): Promise<Uint8Array<ArrayBuffer>[]> {
  const encoder = await createEncoder("audio/mpeg", wasm);
  encoder.configure({ channels: channels.length === 1 ? 1 : 2, sampleRate, bitrate: BITRATE });
  const mp3: Uint8Array<ArrayBuffer>[] = [];
  // A second at a time. What it gives is its own memory, used again: copied
  for (let from = 0; from < channels[0]!.length; from += sampleRate)
    mp3.push(
      new Uint8Array(encoder.encode(channels.map((c) => c.subarray(from, from + sampleRate))))
    );
  mp3.push(new Uint8Array(encoder.finalize()));
  return mp3;
}

self.onmessage = ({ data }: MessageEvent<Mp3Request>) => {
  const answer = (message: Mp3Answer) => self.postMessage(message);
  encode(data).then(
    (mp3) => answer({ mp3 }),
    (err) => answer({ error: String(err instanceof Error ? err.message : err) })
  );
};
