import { useEffect } from "react";

export const column = {
  flex: "1 1 220px",
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: 12,
} satisfies React.CSSProperties;
export const buttons: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "flex-end",
  gap: 8,
};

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
