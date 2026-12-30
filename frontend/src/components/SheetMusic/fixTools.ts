/** What fixing the score shares between the sheet and the falling notes */
import { useEffect } from "react";
import { useScoreFix } from "../../store/scoreFix";
import { useAppStore } from "../../store/useAppStore";
import { NOTE_VALUES, writtenValue } from "../../utils/scoreFix";
import { readScore, type Score, type ScoreNote } from "../../utils/scoreXml";

export const CANT_FIX = "This note can't be fixed here (a grace note, for example).";

/** How long the notes chosen are as they're written, in ticks; 0 if they differ */
export function lengthOf(notes: ScoreNote[]): number {
  const [first, ...others] = notes.map((n) => n.duration * (n.tuplet ? 1.5 : 1));
  return first && others.every((t) => Math.abs(t - first) < 0.5) ? first : 0;
}

/** The length with a dot, or without the one it has; null: it can't have one */
export function dottedLength(ticks: number): number | null {
  const value = writtenValue(ticks);
  return value && (value.dot ? value.ticks : value.ticks * 1.5);
}

export const chosenNotes = (score: Score, chosen: number[]) =>
  chosen.flatMap((id) => score.byId.get(id) ?? []);

/** `handsOnly`: on the falling notes, where only the hand can change */
export function useFixKeys(on: boolean, handsOnly = false) {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (useAppStore.getState().appMode !== "practice") return;
      const s = useScoreFix.getState();
      const { chosen } = s;
      if (e.key === "Escape") {
        if (s.adding) return s.setAdding(false);
        if (!s.several && chosen.length < 2) return s.setFixing(false);
        s.setSeveral(false);
        return s.choose(null);
      }
      const key = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey) {
        if (key === "z") {
          e.preventDefault();
          return e.shiftKey ? s.redo() : s.undo();
        }
        if (key === "a" && !e.altKey && s.page === "notes") {
          e.preventDefault();
          const score = openScore();
          if (!score) return;
          const bars = new Set(chosenNotes(score, chosen).map((n) => n.bar));
          s.add(score.notes.flatMap((n) => (n.pitch && !n.grace && bars.has(n.bar) ? n.id : [])));
        }
        return;
      }
      if (e.altKey || s.page !== "notes" || !(chosen.length || s.adding)) return;
      const value = NOTE_VALUES[Number(key) - 1];
      const setLength = (ticks: number) =>
        s.adding ? s.setLength(ticks) : s.fix({ kind: "length", ticks });
      if (key === "h" && !s.adding) s.fix({ kind: "hand" });
      else if (handsOnly) return;
      else if (value) setLength(value.ticks);
      else if (key === ".") {
        const score = openScore();
        const now = s.adding ? s.length : score ? lengthOf(chosenNotes(score, chosen)) : 0;
        const to = now ? dottedLength(now) : null;
        if (to) setLength(to);
      } else if (s.adding) return;
      else if (key === "arrowup") s.fix({ kind: "step", by: 1 });
      else if (key === "arrowdown") s.fix({ kind: "step", by: -1 });
      else if (key === "delete" || key === "backspace") s.fix({ kind: "delete" });
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on, handsOnly]);
}

function openScore(): Score | null {
  const xml = useAppStore.getState().document?.musicXml;
  return xml ? readScore(xml) : null;
}
