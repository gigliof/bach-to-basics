import { usePractiseBars } from "../store/practiseBars";
import { useAppStore } from "../store/useAppStore";
import { isExerciseId } from "../utils/exerciseId";
import { isStudyId } from "../utils/studies";

/** The open song, and why it can't be played another way now (null: it can) */
export function useSongChoice() {
  const doc = useAppStore((s) => s.document);
  const testing = useAppStore((s) => s.testState?.phase === "running");
  const practising = usePractiseBars((s) => !!s.session && !s.session.done);
  // The app's scales and reading pieces have levels and keys of their own
  const own = !!doc && (!isExerciseId(doc.id) || isStudyId(doc.id));
  const why = !doc
    ? "Open a song first"
    : !own
      ? "Not in this exercise"
      : !doc.notes.length
        ? "The song has no notes yet"
        : testing
          ? "Not during a test"
          : practising
            ? "End the practice first"
            : null;
  return { doc, playable: own && doc.notes.length > 0 ? doc : null, why };
}
