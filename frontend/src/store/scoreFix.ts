/** Fixing the score on the sheet (utils/scoreFix.ts): the note chosen, undo and redo. */
import type { ScoreSnapshot } from "@bach-to-basics/shared";
import { create } from "zustand";
import { syncEngine } from "../engine/SyncEngine";
import { snapshotScore, fixScore, withScore, type ScoreFix } from "../utils/scoreFix";
import { TICKS, midiOf, readScore } from "../utils/scoreXml";
import { useAppStore } from "./useAppStore";

const HISTORY_LIMIT = 100;

interface Moment {
  score: ScoreSnapshot;
  chosen: number | null;
}

interface ScoreFixState {
  /** Fixing notes: a tap on the sheet chooses one */
  fixing: boolean;
  /** The tools shown: for a note, or for the time and key of the score */
  page: "notes" | "score";
  /** The number of the note (or rest) chosen in the score */
  chosen: number | null;
  /** Adding notes: a tap puts one there */
  adding: boolean;
  /** How long the notes added are, in ticks */
  length: number;
  /** The bar a new time or key signature starts at, or the bar lines move from; null: the whole song */
  from: number | null;
  past: Moment[];
  future: Moment[];
  setFixing: (on: boolean) => void;
  setPage: (page: "notes" | "score") => void;
  choose: (id: number | null) => void;
  setAdding: (on: boolean) => void;
  setLength: (ticks: number) => void;
  setFrom: (bar: number | null) => void;
  fix: (fix: ScoreFix) => void;
  undo: () => void;
  redo: () => void;
  /** The score as it was imported (Undo brings the fixes back) */
  restore: () => void;
}

export const useScoreFix = create<ScoreFixState>((set, get) => {
  /** Put a document with another score in place of the open one */
  const show = (doc: ReturnType<typeof withScore>) => {
    // The card's picture is of the score as it was
    useAppStore.setState((s) => ({
      document: doc,
      testReview: null, // it was of the notes as they were
      library: s.library.map((e) => (e.id === doc.id ? { ...e, thumbnail: undefined } : e)),
    }));
    syncEngine.replaceNotes(doc);
    // The bar lines moved: the bar chosen may be gone
    const { from } = get();
    const bars = readScore(doc.musicXml!).parts[0]?.length ?? 0;
    if (from !== null && from >= bars) set({ from: null });
  };
  const moment = (): Moment | null => {
    const doc = useAppStore.getState().document;
    return doc?.musicXml ? { score: snapshotScore(doc), chosen: get().chosen } : null;
  };
  const goTo = (from: Moment[], back: "past" | "future") => {
    const to = from[from.length - 1];
    const doc = useAppStore.getState().document;
    const now = moment();
    if (!to || !doc || !now) return;
    const rest = from.slice(0, -1);
    set(
      back === "past"
        ? { past: rest, future: [...get().future, now], chosen: to.chosen }
        : { future: rest, past: [...get().past, now], chosen: to.chosen }
    );
    // Without one kept, the score open is the one imported: Restore still needs it
    const scoreSnapshot = doc.scoreSnapshot ?? snapshotScore(doc);
    show(withScore({ ...doc, scoreSnapshot }, to.score));
  };

  return {
    fixing: false,
    page: "notes",
    chosen: null,
    adding: false,
    length: TICKS,
    from: null,
    past: [],
    future: [],

    setFixing: (on) => {
      const app = useAppStore.getState();
      if (on) {
        // An easier version is made from the original, with its fixes
        if (app.document?.version) return;
        // On the sheet, notes are fixed as they're written
        if (app.settings.transposeSemitones !== 0) {
          useAppStore.setState({
            notice: "Notes are fixed in the key they're written in: set Transpose to 0 first.",
          });
          return;
        }
        if (app.inkMode) app.setInkMode(false);
        if (app.reviewOpen) app.setReviewOpen(false);
        if (app.status === "playing") app.pause();
      }
      set({ fixing: on, page: "notes", chosen: null, adding: false, from: null });
    },

    setPage: (page) => set({ page, chosen: null, adding: false, from: null }),
    choose: (id) => set({ chosen: id }),
    setAdding: (adding) => set({ adding, chosen: null }),
    setLength: (length) => set({ length }),
    setFrom: (from) => set({ from }),

    fix: (change) => {
      const doc = useAppStore.getState().document;
      const before = moment();
      const { chosen, past } = get();
      if (!doc || !before) return;
      const fixed = fixScore(doc, chosen, change);
      if ("why" in fixed) {
        useAppStore.setState({ notice: fixed.why });
        return;
      }
      set({ past: [...past, before].slice(-HISTORY_LIMIT), future: [], chosen: fixed.id });
      show(fixed.doc);
      // Hear what it is now
      const note =
        fixed.id !== null && ["step", "alter", "place", "fill"].includes(change.kind)
          ? readScore(fixed.doc.musicXml!).byId.get(fixed.id)
          : null;
      if (note?.pitch) {
        const midi = midiOf(note.pitch);
        void syncEngine.wakeAudio();
        syncEngine.playMidi(midi, 80, { audition: true });
        setTimeout(() => syncEngine.stopMidi(midi), 500);
      }
    },

    undo: () => goTo(get().past, "past"),
    redo: () => goTo(get().future, "future"),

    restore: () => {
      const doc = useAppStore.getState().document;
      const before = moment();
      if (!doc?.scoreSnapshot || !before) return;
      set({ past: [...get().past, before].slice(-HISTORY_LIMIT), future: [], chosen: null });
      show(withScore(doc, doc.scoreSnapshot));
    },
  };
});

useAppStore.subscribe((state, prev) => {
  const { fixing } = useScoreFix.getState();
  // Another song: its fixes are its own
  if (state.document?.id !== prev.document?.id)
    useScoreFix.setState({ fixing: false, chosen: null, adding: false, past: [], future: [] });
  // Drawing, or another key on the sheet: not both at once
  else if (fixing && (state.inkMode || state.settings.transposeSemitones !== 0))
    useScoreFix.setState({ fixing: false, chosen: null, adding: false });
});
