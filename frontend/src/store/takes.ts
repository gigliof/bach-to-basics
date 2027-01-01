/**
 * What you play along with the songs: the last time is held until you play
 * again, and the ones you keep stay with the song. One can be listened to: its
 * notes take the place of the song's, over what was written.
 */
import { create } from "zustand";
import type { MusicDocument, NoteEvent } from "@bach-to-basics/shared";
import bus from "../engine/EventBus";
import { syncEngine } from "../engine/SyncEngine";
import { startTakeRecorder } from "../engine/TakeRecorder";
import type { TestResult } from "../engine/TestScorer";
import { newId } from "../utils/id";
import { takeAsNotes, takeFrom, type Take, type TakeLog } from "../utils/takes";
// (Before keepSongs, which starts with it)
import { setPlayInstead, useAppStore, type AppState } from "./useAppStore";
import { holdPractice } from "./keepSongs";
import { changeTakes, loadTakes, mergeTakes } from "./library";
import { usePractiseBars } from "./practiseBars";
import { useScoreFix } from "./scoreFix";

export type Hear = "you" | "song" | "both";

/** A take being listened to */
export interface Listening {
  take: Take;
  hear: Hear;
  /** Its notes, in the order they start, and the ones that were wrong */
  notes: NoteEvent[];
  wrong: ReadonlySet<string>;
}

interface TakesState {
  /** The last time the open song was played; null once it's kept */
  last: Take | null;
  /** The ones kept of the open song and version, the first played first */
  kept: Take[];
  /** The list is open */
  listOpen: boolean;
  /** The listened take is being compared with another */
  comparing: boolean;
  listening: Listening | null;
  setListOpen: (open: boolean) => void;
  setComparing: (on: boolean) => void;
  /** Keep the last one */
  keep: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  listen: (take: Take) => void;
  setHear: (hear: Hear) => void;
  /** Back to the song, as it was */
  close: () => void;
  /** Practise the bars this take went worst in */
  practise: (take: Take) => void;
}

/** How the song was being played, to put back */
type Before = Pick<
  AppState,
  "loopStart" | "loopEnd" | "tempoMultiplier" | "waitMode" | "testReview"
>;
let before: Before | null = null;

const versionOf = (doc: MusicDocument): Take["version"] => doc.version ?? "original";

/** The result as a Test of the song gives it: wrong keys where they sound now */
const asReview = ({ result }: Take): TestResult => {
  const by = useAppStore.getState().settings.transposeSemitones;
  return { ...result, wrongKeys: result.wrongKeys.map((k) => ({ ...k, midi: k.midi + by })) };
};

/** The last moment of a take rings out a little (seconds) */
const RING_OUT = 0.8;

export const useTakes = create<TakesState>((set, get) => {
  const play = () => {
    const { listening } = get();
    if (!listening) return;
    const { from, to } = listening.take;
    const { currentSeconds } = syncEngine.state;
    // From its start, if it's nowhere in it
    const inside = currentSeconds >= from - 1 && currentSeconds < to;
    void syncEngine.play(inside ? undefined : from);
  };

  const sound = ({ hear, notes, take }: Listening, doc: MusicDocument) => {
    if (hear === "song") return syncEngine.playInstead(null);
    const both = () => [...notes, ...doc.notes].sort((a, b) => a.startSeconds - b.startSeconds);
    syncEngine.playInstead(hear === "you" ? notes : both(), take.pedal);
  };

  const putBack = () => {
    if (!before) return;
    const was = before;
    before = null;
    setPlayInstead(null);
    syncEngine.playInstead(null);
    const app = useAppStore.getState();
    const { settings } = app;
    app.setLoopPoints(was.loopStart, was.loopEnd);
    app.setTempoMultiplier(was.tempoMultiplier);
    app.setWaitMode(was.waitMode);
    syncEngine.setActiveHands(settings.activeHands);
    syncEngine.setHandVolume(settings.handVolume);
    syncEngine.setCountInBars(settings.countInBars);
    syncEngine.setSpeedTrainer(settings.speedTrainer);
    useAppStore.setState({ testReview: was.testReview, reviewOpen: false });
    holdPractice(null);
  };

  return {
    last: null,
    kept: [],
    listOpen: false,
    comparing: false,
    listening: null,

    setListOpen: (listOpen) => {
      if (listOpen && syncEngine.state.status !== "stopped") syncEngine.pause();
      set({ listOpen });
    },
    setComparing: (comparing) => {
      if (comparing && syncEngine.state.status !== "stopped") syncEngine.pause();
      set({ comparing });
    },

    keep: async () => {
      const { last } = get();
      const doc = useAppStore.getState().document;
      if (!last || !doc) return;
      set((s) => ({ last: null, kept: mergeTakes(s.kept, [last]) }));
      if (await changeTakes(doc.id, (kept) => mergeTakes(kept, [last]))) return;
      useAppStore.setState({
        loadError: "Couldn't keep this take: the browser has no room for it on this device.",
      });
    },

    remove: async (id) => {
      const doc = useAppStore.getState().document;
      if (get().listening?.take.id === id) get().close();
      set((s) => ({ kept: s.kept.filter((t) => t.id !== id) }));
      if (doc) await changeTakes(doc.id, (kept) => kept.filter((t) => t.id !== id));
    },

    listen: (take) => {
      const app = useAppStore.getState();
      const { document: doc } = app;
      if (!doc || app.videoOn || app.testState?.phase === "running") return;
      if (syncEngine.state.status !== "stopped") syncEngine.pause();
      usePractiseBars.getState().end();
      useScoreFix.getState().setFixing(false);
      app.closeTest();
      if (app.inkMode) app.setInkMode(false);
      if (!before) {
        const { loopStart, loopEnd, tempoMultiplier, waitMode, testReview } =
          useAppStore.getState();
        before = { loopStart, loopEnd, tempoMultiplier, waitMode, testReview };
      }
      holdPractice({});
      setPlayInstead(play);
      app.setWaitMode(false);
      app.setLoopPoints(null, null);
      app.setTempoMultiplier(take.tempoPct / 100);
      // Everything is heard, whatever you practise with
      syncEngine.setActiveHands(new Set(["left", "right"]));
      syncEngine.setHandVolume({ left: 1, right: 1 });
      syncEngine.setCountInBars(0);
      syncEngine.setSpeedTrainer({ ...app.settings.speedTrainer, enabled: false });

      const listening: Listening = { take, hear: "you", ...takeAsNotes(take, doc) };
      set({ listening, listOpen: false, comparing: false });
      // On the sheet, the same marks as a Test's
      useAppStore.setState({
        testReview: { docId: doc.id, result: asReview(take) },
        reviewOpen: true,
      });
      sound(listening, doc);
      syncEngine.seek(take.from);
      play();
    },

    setHear: (hear) => {
      const { listening } = get();
      const doc = useAppStore.getState().document;
      if (!listening || !doc) return;
      const next = { ...listening, hear };
      set({ listening: next });
      sound(next, doc);
    },

    close: () => {
      if (!get().listening) return;
      if (syncEngine.state.status !== "stopped") syncEngine.pause();
      set({ listening: null, comparing: false });
      putBack();
    },

    practise: (take) => {
      const doc = useAppStore.getState().document;
      if (!doc) return;
      get().close();
      useAppStore.setState({ testReview: { docId: doc.id, result: asReview(take) } });
      usePractiseBars.getState().begin();
    },
  };
});

// ── Writing down what's played ────────────────────────────────────────────────

/** What's played in steps, with a video or waiting for you isn't the song played through */
function wanted(): boolean {
  const { document: doc, waitMode, videoOn } = useAppStore.getState();
  const { session, choosing } = usePractiseBars.getState();
  const inSteps = choosing || (!!session && !session.done);
  return !!doc?.notes.length && !waitMode && !videoOn && !inSteps && !useTakes.getState().listening;
}

function hold(log: TakeLog) {
  const { document: doc, testState } = useAppStore.getState();
  if (!doc) return;
  // (Its result is in by now: both wait the same moment for the last notes)
  const test = !log.cut && testState?.phase === "results" ? testState : undefined;
  const take = takeFrom(
    { ...log, ...(test && { test: { hands: test.hands, result: test.result } }) },
    { id: newId(), at: new Date().toISOString(), version: versionOf(doc) }
  );
  if (take) useTakes.setState({ last: take });
}

startTakeRecorder({
  wanted,
  transpose: () => useAppStore.getState().settings.transposeSemitones,
  total: () => useAppStore.getState().document?.totalDuration ?? 0,
  onLog: hold,
});

// ── Following the app ─────────────────────────────────────────────────────────

// A take ends before the song does: stop there
bus.on("transport:tick", ({ seconds }) => {
  const { listening } = useTakes.getState();
  if (!listening || seconds < listening.take.to + RING_OUT) return;
  if (syncEngine.state.status !== "playing" || syncEngine.state.loopEnd !== null) return;
  // (Not in the middle of this frame)
  queueMicrotask(() => {
    if (syncEngine.state.status !== "playing" || !useTakes.getState().listening) return;
    syncEngine.pause();
    syncEngine.seek(listening.take.from);
  });
});

/** The takes kept of the song that's open, in this version of it */
async function readKept(doc: MusicDocument) {
  const all = await loadTakes(doc.id);
  const open = useAppStore.getState().document;
  if (open?.id !== doc.id || versionOf(open) !== versionOf(doc)) return;
  useTakes.setState((s) => ({
    kept: mergeTakes(
      s.kept,
      all.filter((t) => t.version === versionOf(doc))
    ),
  }));
}

useAppStore.subscribe((app, prev) => {
  const { listening, close } = useTakes.getState();
  const doc = app.document;
  const was = prev.document;
  if (doc?.id !== was?.id || doc?.version !== was?.version) {
    if (before) before.testReview = null; // it was of the notes being left
    close();
    useTakes.setState({ last: null, kept: [], listOpen: false });
    if (doc) void readKept(doc);
  } else if (listening && (app.videoOn || app.testState)) close();
});
useScoreFix.subscribe(({ fixing }) => {
  if (fixing) useTakes.getState().close();
});
