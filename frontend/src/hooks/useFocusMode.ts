/**
 * Focus mode: only the music. The header and the bars at the bottom hide, the
 * app goes full screen where the browser allows it, and a small pill in the
 * corner (components/Focus/FocusMode.tsx) keeps Play / Pause and the way out.
 * F toggles it, Escape leaves.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAppStore } from "../store/useAppStore";

type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FullscreenEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const fullscreenElement = () => {
  const d = document as FullscreenDoc;
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
};

/** Full screen where the browser allows it (not every iPad browser does) */
async function enterFullscreen(): Promise<boolean> {
  const el = document.documentElement as FullscreenEl;
  try {
    if (el.requestFullscreen) await el.requestFullscreen();
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    else return false;
    return true;
  } catch {
    return false; // refused: focus mode works without it
  }
}

function exitFullscreen() {
  const d = document as FullscreenDoc;
  if (!fullscreenElement()) return;
  try {
    void (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.())?.catch?.(() => {});
  } catch {
    /* already out */
  }
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

export function useFocusMode(): [boolean, (on: boolean) => void] {
  const [focus, setFocusState] = useState(false);
  // Full screen that focus mode asked for (so leaving it ends focus mode)
  const ownFullscreen = useRef(false);

  const setFocus = useCallback((on: boolean) => {
    setFocusState(on);
    if (on) {
      void enterFullscreen().then((ok) => {
        ownFullscreen.current = ok;
      });
    } else {
      if (ownFullscreen.current) exitFullscreen();
      ownFullscreen.current = false;
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const { appMode, document: doc } = useAppStore.getState();
      if (e.key === "Escape" && focus) {
        e.preventDefault();
        setFocus(false);
      } else if ((e.key === "f" || e.key === "F") && appMode === "practice" && doc) {
        e.preventDefault();
        setFocus(!focus);
      }
    };
    // Leaving full screen the browser's way (Escape, its own button) leaves focus too
    const onFullscreen = () => {
      if (!fullscreenElement() && ownFullscreen.current) {
        ownFullscreen.current = false;
        setFocusState(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFullscreen);
    document.addEventListener("webkitfullscreenchange", onFullscreen);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFullscreen);
      document.removeEventListener("webkitfullscreenchange", onFullscreen);
    };
  }, [focus, setFocus]);

  // Nothing to focus on any more (the song closed, or another mode): leave
  useEffect(() => {
    if (!focus) return;
    return useAppStore.subscribe((st) => {
      if (!st.document || st.appMode !== "practice") setFocus(false);
    });
  }, [focus, setFocus]);

  return [focus, setFocus];
}
