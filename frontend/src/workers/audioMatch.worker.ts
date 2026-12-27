// Web Worker: finds the bars of a score in a recording (a few seconds).

import { matchBars, type MatchNote } from "../utils/audioMatch";
import type { PlayedBar } from "../utils/videoSync";

export interface MatchRequest {
  samples: Float32Array;
  rate: number;
  notes: MatchNote[];
  bars: PlayedBar[];
  seconds: number;
}

self.onmessage = (e: MessageEvent<MatchRequest>) => {
  const { samples, rate, notes, bars, seconds } = e.data;
  self.postMessage(matchBars(samples, rate, notes, bars, seconds));
};
