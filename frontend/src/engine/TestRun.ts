/**
 * TestRun - wires one Test Mode run to the live app: feeds the piece's notes
 * and the player's key presses into a TestScorer, and reports when the run
 * finishes (end of the tested section) or is cancelled (pause, stop, seek).
 */
import type { NoteEvent, PlayedNote } from "@bach-to-basics/shared";
import bus from "./EventBus";
import { syncEngine } from "./SyncEngine";
import {
  TEST_WINDOW_MS,
  TestScorer,
  type TestHand,
  type TestResult,
  type TestTotals,
} from "./TestScorer";

export interface TestRunOptions {
  hands: Set<TestHand>;
  fromSeconds: number;
  toSeconds: number;
  /** Where to be when it ends, for another pass (not given: it stops) */
  backTo?: number;
  onUpdate: (totals: TestTotals) => void;
  onFinish: (result: TestResult) => void;
  onCancel: () => void;
}

/** A note this close to the end of the section is the next one's */
const AT_END_SECONDS = 0.02;

/** Starts a run; returns a function that cancels it. */
export function startTestRun(opts: TestRunOptions): () => void {
  const scorer = new TestScorer();
  const now = () => performance.now();
  // (The first note after the section can sound just as it ends: it doesn't count)
  const isScored = (n: NoteEvent) =>
    n.startSeconds < opts.toSeconds - AT_END_SECONDS &&
    (n.hand === "unknown" || opts.hands.has(n.hand as TestHand));
  let active = true;
  // Where the piece is between two notes, counted from the last one
  let last: { at: number; seconds: number } | null = null;

  const push = () => opts.onUpdate(scorer.totals);
  const onNote = (n: PlayedNote) => {
    const at = now();
    last = { at, seconds: n.startSeconds };
    const ms = ((n.endSeconds - n.startSeconds) * 1000) / syncEngine.state.tempoMultiplier;
    const ornament = n.ornament && {
      midis: new Set(n.ornament.map((o) => o.midi)),
      until: at + ms,
    };
    const { id, midi } = n;
    const hand = n.hand as TestHand | "unknown";
    scorer.noteStarted({ id, midi, hand }, at, isScored(n), ornament);
    push();
  };
  const onInput = ({ midi, audition }: { midi: number; audition?: boolean }) => {
    if (audition) return; // a note clicked on the sheet to hear it, not played
    const at = now();
    const { tempoMultiplier } = syncEngine.state;
    const seconds = last
      ? last.seconds + ((at - last.at) / 1000) * tempoMultiplier
      : opts.fromSeconds;
    scorer.input(midi, at, seconds);
    push();
  };
  const onState = ({ status }: { status: string }) => {
    if (status === "paused" || status === "stopped") cancel();
  };
  const timer = setInterval(() => {
    scorer.advance(now());
    push();
  }, 250);

  function detach() {
    active = false;
    clearInterval(timer);
    bus.off("note:on", onNote);
    bus.off("transport:stateChange", onState);
    bus.off("transport:seek", cancel);
    bus.off("test:finished", onFinished);
  }
  function cancel() {
    if (!active) return;
    detach();
    bus.off("input:note:on", onInput);
    syncEngine.endTest();
    opts.onCancel();
  }
  function onFinished() {
    if (!active) return;
    detach();
    // Keep listening to the keyboard for one more hit window, so the last
    // notes of the section get the same chance as every other note.
    setTimeout(() => {
      bus.off("input:note:on", onInput);
      opts.onFinish(scorer.finish());
    }, TEST_WINDOW_MS);
  }

  bus.on("note:on", onNote);
  bus.on("input:note:on", onInput);
  bus.on("transport:stateChange", onState);
  bus.on("transport:seek", cancel);
  bus.on("test:finished", onFinished);

  syncEngine.beginTest(opts.hands, opts.toSeconds, opts.backTo);
  syncEngine.play(opts.fromSeconds).catch(cancel);
  return cancel;
}
