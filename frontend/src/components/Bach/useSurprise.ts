import { useState } from "react";
import { nextSurprise, REST, type Pose } from "./poses";

/** What Bach is up to: something else at each opening, and the same until the next */
export function useSurprise(open: boolean): Pose {
  const [seen, setSeen] = useState<Pose[]>(["stand"]);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSeen((s) => [...s.slice(-REST), nextSurprise(s)]);
  }
  return seen[seen.length - 1]!;
}
