/**
 * WaitRun - one pass of a few bars in Wait mode. There's no clock, so nothing
 * comes late or is missed: what counts against it are the wrong keys.
 */
import type { PlayedNote } from "@bach-to-basics/shared";
import bus from "./EventBus";
import { syncEngine } from "./SyncEngine";
import type { TestHand } from "./TestScorer";

export interface WaitRunOptions {
  hands: Set<TestHand>;
  fromSeconds: number;
  toSeconds: number;
  onFinish: (pass: { score: number; keys: number }) => void;
  onCancel: () => void;
}

/** A key belongs to a note this close to where the music stands (seconds in the piece) */
const NEAR_SECONDS = 0.75;

/** Starts a pass; returns a function that cancels it. */
export function startWaitRun(opts: WaitRunOptions): () => void {
  let active = true;
  let keys = 0;
  let wrong = 0;
  // As they come from the engine, in the key they sound in
  const notes = new Map<string, { midis: Set<number>; from: number; to: number }>();

  const onUpcoming = (n: PlayedNote) => {
    if (n.hand !== "unknown" && !opts.hands.has(n.hand)) return;
    if (n.startSeconds >= opts.toSeconds - 0.02) return;
    const ornament = n.ornament?.map((o) => o.midi) ?? [];
    notes.set(n.id, {
      midis: new Set([n.midi, ...ornament]),
      from: n.startSeconds - NEAR_SECONDS,
      // The keys of a trill come for as long as it lasts
      to: (ornament.length ? n.endSeconds : n.startSeconds) + NEAR_SECONDS,
    });
  };
  const onInput = ({ midi, audition }: { midi: number; audition?: boolean }) => {
    if (audition) return;
    keys++;
    const at = syncEngine.state.currentSeconds;
    const right = [...notes.values()].some((n) => n.midis.has(midi) && at >= n.from && at <= n.to);
    if (!right) wrong++;
  };
  const onState = ({ status }: { status: string }) => {
    if (status === "paused" || status === "stopped") cancel();
  };
  function detach() {
    active = false;
    bus.off("note:upcoming", onUpcoming);
    bus.off("input:note:on", onInput);
    bus.off("transport:stateChange", onState);
    bus.off("transport:seek", cancel);
    bus.off("test:finished", onFinished);
  }
  function cancel() {
    if (!active) return;
    detach();
    syncEngine.endTest();
    opts.onCancel();
  }
  function onFinished() {
    if (!active) return;
    detach();
    const total = notes.size + wrong;
    const score = total ? Math.round((notes.size / total) * 100) : 100;
    // (after the engine is done with this pass)
    setTimeout(() => opts.onFinish({ score, keys }), 0);
  }

  bus.on("note:upcoming", onUpcoming);
  bus.on("input:note:on", onInput);
  bus.on("transport:stateChange", onState);
  bus.on("transport:seek", cancel);
  bus.on("test:finished", onFinished);

  syncEngine.beginTest(opts.hands, opts.toSeconds, opts.fromSeconds);
  syncEngine.play(opts.fromSeconds).catch(cancel);
  return cancel;
}
