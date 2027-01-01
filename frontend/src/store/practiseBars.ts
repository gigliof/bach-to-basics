/**
 * Practising a few bars step by step, pass after pass: the ones a Test went
 * worst in (utils/hardBars.ts), or learning them by heart (utils/memory.ts).
 */
import { create } from "zustand";
import bus from "../engine/EventBus";
import { syncEngine } from "../engine/SyncEngine";
import { startTestRun } from "../engine/TestRun";
import type { TestHand, TestResult } from "../engine/TestScorer";
import { startWaitRun } from "../engine/WaitRun";
import {
  CLEAN_PASSES,
  afterPass,
  freshPasses,
  hardBars,
  playedBars,
  practiseSteps,
  testedHands,
  type Passes,
  type PractiseStep,
  type Stretch,
} from "../utils/hardBars";
import {
  afterMemoryPass,
  forgottenBars,
  freshMemory,
  memorySteps,
  type Chapter,
  type Memory,
  type MemoryStep,
} from "../utils/memory";
import { useScoreFix } from "./scoreFix";
import { setPlayInstead, useAppStore } from "./useAppStore";
import { layoutFor, type AppSettings } from "./settings";
import { holdPractice } from "./keepSongs";

/** Learning by heart: its bars, and how remembering goes */
export interface MemorySession extends Memory {
  chapters: Chapter[];
  index: number;
  /** The covered bar being looked at */
  peeking: number | null;
}

export interface PractiseSession {
  docId: string;
  tested: TestHand[];
  /** What the test found, the hardest first, and which of them this is */
  stretches: Stretch[];
  index: number;
  steps: (PractiseStep & Partial<MemoryStep>)[];
  step: number;
  passes: Passes;
  /** Null: these are a Test's hardest bars */
  memory: MemorySession | null;
  /** It's over: the best pass at full speed (null: none was played) */
  done: { score: number | null } | null;
}

interface PractiseState {
  session: PractiseSession | null;
  /** Choosing what to learn by heart */
  choosing: boolean;
  setChoosing: (on: boolean) => void;
  /** Learn bars by heart; `again`: only the last step, from memory */
  learn: (chapters: Chapter[], index: number, hands: TestHand[], again?: boolean) => void;
  /** Look at a covered bar while it's held (null: let go) */
  peek: (bar: number | null) => void;
  /** Practise one of the stretches the last Test found */
  begin: (index?: number) => void;
  /** On to the next step, or to how it went after the last */
  next: () => void;
  /** Back to how everything was before */
  end: () => void;
  /** Test the piece (or the loop) again, as it was tested before */
  testAgain: () => void;
}

/** How the piece was being played, to put back at the end */
interface Before {
  loopStart: number | null;
  loopEnd: number | null;
  tempo: number;
  waitMode: boolean;
  hands: Set<TestHand>;
  layout: Layout;
}

type Layout = Pick<AppSettings, "layoutMode" | "songLayoutMode" | "exerciseLayoutMode">;

let before: Before | null = null;
let cancelRun: (() => void) | null = null;
/** Counts the passes, so one that was left can't report later */
let pass = 0;
/** The best score of the step's passes */
let best: number | null = null;

export const usePractiseBars = create<PractiseState>((set, get) => {
  const going = () => {
    const { session } = get();
    return session && !session.done ? session : null;
  };

  /** Stop the pass being played, if any, and stay at its bars */
  const halt = (at?: number) => {
    pass++;
    const cancel = cancelRun;
    cancelRun = null;
    cancel?.();
    if (syncEngine.state.status !== "stopped") syncEngine.pause();
    if (at !== undefined) syncEngine.seek(at);
  };

  const play = () => {
    const s = going();
    if (!s) return;
    const step = s.steps[s.step]!;
    halt(step.start);
    const id = pass;
    let keys = 0;
    const onKey = ({ audition }: { audition?: boolean }) => {
      if (!audition) keys++;
    };
    bus.on("input:note:on", onKey);
    const { settings } = useAppStore.getState();
    if (syncEngine.state.metronomeEnabled !== settings.metronomeEnabled)
      syncEngine.setMetronome(settings.metronomeEnabled);
    const run = {
      hands: new Set(step.hands),
      fromSeconds: step.start,
      toSeconds: step.end,
      onFinish: (result: { score: number } & Partial<TestResult>) => {
        bus.off("input:note:on", onKey);
        if (id === pass) finished(result, keys);
      },
      onCancel: () => {
        bus.off("input:note:on", onKey);
        if (id !== pass) return;
        cancelRun = null;
        // Moved to another place while it played: from the first bar again
        queueMicrotask(() => {
          if (id === pass && going() && syncEngine.state.status === "playing") play();
        });
      },
    };
    // (Wait can be switched off on the way)
    if (syncEngine.state.waitMode) {
      syncEngine.setCountInBars(0);
      cancelRun = startWaitRun(run);
    } else {
      syncEngine.setCountInBars(Math.max(1, settings.countInBars) as 1 | 2);
      cancelRun = startTestRun({ ...run, backTo: step.start, onUpdate: () => {} });
    }
  };

  const finished = (result: { score: number } & Partial<TestResult>, keys: number) => {
    cancelRun = null;
    const s = going();
    if (!s) return;
    if (!keys) {
      // Nobody played: with a keyboard connected, it waits for Play. Without
      // one it goes on, to be played along with, and Next moves on
      if (!useAppStore.getState().midiEnabled) play();
      return;
    }
    const { score } = result;
    const step = s.steps[s.step]!;
    best = Math.max(best ?? 0, score);
    let passes: Passes;
    if (s.memory) {
      const doc = useAppStore.getState().document!;
      const { missedNotes = [], wrongKeys = [] } = result;
      const missed = forgottenBars(
        { missedNotes, wrongKeys },
        doc.notes,
        playedBars(doc),
        step.hands,
        step
      );
      const after = afterMemoryPass(s.passes, s.memory, step.hidden ?? [], score, missed);
      passes = after.passes;
      // (A bar still being held stays in view, and counts for the next pass too)
      const { peeking } = s.memory;
      const peeked = peeking === null ? [] : [peeking];
      set({ session: { ...s, passes, memory: { ...s.memory, ...after.memory, peeked } } });
    } else {
      passes = afterPass(s.passes, score, step.wait);
      set({ session: { ...s, passes } });
    }
    if (passes.clean >= CLEAN_PASSES) return get().next();
    if (passes.speed !== s.passes.speed) setSpeed(passes.speed);
    play();
  };

  const setSpeed = (speed: number) =>
    useAppStore.getState().setTempoMultiplier(Math.max(0.25, (before?.tempo ?? 1) * speed));

  /** Set everything up for a step and play it */
  const open = (session: PractiseSession) => {
    halt();
    best = null;
    set({ session });
    const step = session.steps[session.step]!;
    const app = useAppStore.getState();
    // From memory, the app plays the hand that isn't being learnt
    app.setActiveHands(
      new Set(session.memory ? [...(before?.hands ?? []), ...step.hands] : step.hands)
    );
    app.setWaitMode(step.wait);
    app.setLoopPoints(step.start, step.end);
    setSpeed(step.speed);
    play();
  };

  /** Loop, speed, hands and Wait as they were */
  const putBack = () => {
    if (!before) return;
    const was = before;
    before = null;
    holdPractice(null);
    setPlayInstead(null);
    const app = useAppStore.getState();
    if (app.fromMemory)
      useAppStore.setState(({ document: doc, settings }) => {
        const next = { ...settings, ...was.layout };
        // (another piece may be open by now, in its own view)
        if (doc) next.layoutMode = layoutFor(doc, next);
        return { settings: next, fromMemory: false };
      });
    app.setWaitMode(was.waitMode);
    app.setLoopPoints(was.loopStart, was.loopEnd);
    app.setTempoMultiplier(was.tempo);
    app.setActiveHands(was.hands);
    syncEngine.setWaitForHand(app.settings.waitForHand);
    syncEngine.setCountInBars(app.settings.countInBars);
    syncEngine.setSpeedTrainer(app.settings.speedTrainer);
  };

  /** Keep how it was being played, and take over Play */
  const takeOver = () => {
    if (before) return;
    const app = useAppStore.getState();
    const { layoutMode, songLayoutMode, exerciseLayoutMode, activeHands } = app.settings;
    const layout = { layoutMode, songLayoutMode, exerciseLayoutMode };
    before = {
      loopStart: app.loopStart,
      loopEnd: app.loopEnd,
      tempo: app.tempoMultiplier,
      waitMode: app.waitMode,
      hands: activeHands,
      layout,
    };
    holdPractice({ activeHands, ...layout });
    setPlayInstead(play);
    // The steps say which hands to wait for, and how fast
    syncEngine.setWaitForHand("both");
    syncEngine.setSpeedTrainer({ ...app.settings.speedTrainer, enabled: false });
  };

  return {
    session: null,
    choosing: false,
    setChoosing: (choosing) => {
      if (choosing) get().end();
      set({ choosing });
    },

    learn: (chapters, index, hands, again = false) => {
      const app = useAppStore.getState();
      const { document: doc } = app;
      const chapter = chapters[index];
      if (!doc || !chapter || app.videoOn) return;
      set({ choosing: false });
      app.setReviewOpen(false);
      if (app.inkMode) app.setInkMode(false);
      useScoreFix.getState().setFixing(false);
      takeOver();
      useAppStore.setState({ fromMemory: true });
      if (app.settings.layoutMode !== "sheet") app.updateSettings({ layoutMode: "sheet" });
      const steps = memorySteps(chapter, hands);
      const step = again ? steps.length - 1 : 0;
      open({
        docId: doc.id,
        tested: hands,
        stretches: [],
        index: 0,
        steps,
        step,
        passes: freshPasses(steps[step]!),
        memory: { ...freshMemory(), chapters, index, peeking: null },
        done: null,
      });
    },

    peek: (bar) => {
      const s = going();
      if (!s?.memory) return;
      const { peeked } = s.memory;
      set({
        session: {
          ...s,
          memory: {
            ...s.memory,
            peeking: bar,
            peeked: bar === null || peeked.includes(bar) ? peeked : [...peeked, bar],
          },
        },
      });
    },

    begin: (index = 0) => {
      const app = useAppStore.getState();
      const { document: doc, testReview } = app;
      if (!doc || testReview?.docId !== doc.id || app.videoOn) return;
      const known = get().session;
      const stretches =
        known?.docId === doc.id && known.done ? known.stretches : hardBars(testReview.result, doc);
      const stretch = stretches[index];
      if (!stretch) return;
      app.closeTest();
      app.setReviewOpen(false);
      takeOver();
      const tested = testedHands(testReview.result);
      const steps = practiseSteps(stretch, tested);
      open({
        docId: doc.id,
        tested,
        stretches,
        index,
        steps,
        step: 0,
        passes: freshPasses(steps[0]!),
        memory: null,
        done: null,
      });
    },

    next: () => {
      const s = going();
      if (!s) return;
      const step = s.step + 1;
      if (step < s.steps.length) {
        const memory = s.memory && {
          ...s.memory,
          ...freshMemory(s.memory.forgotten),
          peeking: null,
        };
        return open({ ...s, step, memory, passes: freshPasses(s.steps[step]!) });
      }
      halt(s.steps[0]!.start);
      putBack();
      set({ session: { ...s, done: { score: best } } });
    },

    end: () => {
      const s = get().session;
      if (!s) return;
      set({ session: null });
      if (s.done) return;
      halt();
      putBack();
    },

    testAgain: () => {
      const s = get().session;
      get().end();
      if (s) useAppStore.getState().startTest(s.tested);
    },
  };
});

// Another piece, its notes corrected, a video or a new test: it's over
useAppStore.subscribe((app) => {
  const { session, end } = usePractiseBars.getState();
  if (!session) return;
  const over = !session.memory && !app.testReview;
  if (app.document?.id !== session.docId || over || app.videoOn || app.testState) end();
});
useScoreFix.subscribe(({ fixing }) => {
  if (fixing) usePractiseBars.getState().end();
});
