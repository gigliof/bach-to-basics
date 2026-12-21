// Web Worker: plans what both hands do over a song (a second or so for a long one).

import { planHands } from "../hands/plan";
import type { HandNote } from "../hands/assign";

self.onmessage = (e: MessageEvent<{ id: number; notes: HandNote[] }>) => {
  const { id, notes } = e.data;
  const plan = planHands(notes);
  const buffers = [plan.middle, plan.width, plan.hands.left?.frames, plan.hands.right?.frames]
    .filter((a) => a !== undefined)
    .map((a) => a.buffer as ArrayBuffer);
  self.postMessage({ id, plan }, { transfer: buffers });
};
