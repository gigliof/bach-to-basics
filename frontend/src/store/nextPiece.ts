/** Which piece to read at sight next: one you haven't opened, nor skipped. */
import { create } from "zustand";
import { sightId, unreadSight, type SightSpec } from "../utils/sightReading";
import type { SongEntry } from "./library";

interface SkippedState {
  /** Ids of the pieces skipped; only until the app closes, so none is lost */
  skipped: ReadonlySet<string>;
  skip: (spec: SightSpec) => void;
}

export const useSkipped = create<SkippedState>((set) => ({
  skipped: new Set(),
  skip: (spec) => set((s) => ({ skipped: new Set([...s.skipped, sightId(spec)]) })),
}));

export function nextPiece(
  of: Pick<SightSpec, "level" | "hands">,
  library: SongEntry[],
  skipped: ReadonlySet<string>
): SightSpec {
  return unreadSight(of, new Set([...library.map((e) => e.id), ...skipped]));
}
