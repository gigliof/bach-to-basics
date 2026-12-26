/** Fixing notes on the sheet (utils/scoreFix.ts): the note chosen, undo and redo. */
import type { ScoreSnapshot } from "@bach-to-basics/shared";
import { create } from "zustand";
import { syncEngine } from "../engine/SyncEngine";
import { fixNote, snapshotScore, withScore, type NoteFix } from "../utils/scoreFix";
import { midiOf, readScore } from "../utils/scoreXml";
import { useAppStore } from "./useAppStore";

const HISTORY_LIMIT = 100;

interface Moment {
  score: ScoreSnapshot;
  chosen: number | null;
}

interface ScoreFixState {
  /** Fixing notes: a tap on the sheet chooses one */
  fixing: boolean;
  /** The number of the note chosen in the score */
  chosen: number | null;
  past: Moment[];
  future: Moment[];
  setFixing: (on: boolean) => void;
  choose: (id: number | null) => void;
  fix: (fix: NoteFix) => void;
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
      library: s.library.map((e) => (e.id === doc.id ? { ...e, thumbnail: undefined } : e)),
    }));
    syncEngine.replaceNotes(doc);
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
    show(withScore(doc, to.score));
  };

  return {
    fixing: false,
    chosen: null,
    past: [],
    future: [],

    setFixing: (on) => {
      const app = useAppStore.getState();
      if (on) {
        // On the sheet, notes are fixed as they're written
        if (app.settings.transposeSemitones !== 0) {
          useAppStore.setState({
            notice: "Notes are fixed in the key they're written in: set Transpose to 0 first.",
          });
          return;
        }
        if (app.inkMode) app.setInkMode(false);
        if (app.status === "playing") app.pause();
      }
      set({ fixing: on, chosen: null });
    },

    choose: (id) => set({ chosen: id }),

    fix: (change) => {
      const doc = useAppStore.getState().document;
      const before = moment();
      const { chosen, past } = get();
      if (!doc || !before || chosen === null) return;
      const fixed = fixNote(doc, chosen, change);
      if (!fixed) {
        useAppStore.setState({ notice: "This note can't be changed like that." });
        return;
      }
      set({ past: [...past, before].slice(-HISTORY_LIMIT), future: [], chosen: fixed.id });
      show(fixed.doc);
      // Hear what it is now
      const note =
        fixed.id !== null && (change.kind === "step" || change.kind === "alter")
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
    useScoreFix.setState({ fixing: false, chosen: null, past: [], future: [] });
  // Drawing, or another key on the sheet: not both at once
  else if (fixing && (state.inkMode || state.settings.transposeSemitones !== 0))
    useScoreFix.setState({ fixing: false, chosen: null });
});
