import { useEffect } from "react";

export const column = {
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: 14,
} satisfies React.CSSProperties;
/** What to do at a step: its one button first, then the rest as quiet links */
export const actions: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "8px 16px",
};
/** Links about the video itself, by its corner */
export const corner: React.CSSProperties = { ...actions, justifyContent: "flex-end" };

/** Space taps while the video plays (before that, it's Play as always) */
export function useSpaceToTap(playing: boolean, tap: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !playing) return;
      const target = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === "keydown" && !e.repeat) tap();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
    };
  }, [playing, tap]);
}
