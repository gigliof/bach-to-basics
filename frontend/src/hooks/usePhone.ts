import { useSyncExternalStore } from "react";
import { LOW_WINDOW, WHOLE_KEYBOARD_WIDTH } from "../utils/keyboardSize";

function mediaHook(query: string) {
  const media = window.matchMedia(query);
  const subscribe = (onChange: () => void) => {
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  };
  return () => useSyncExternalStore(subscribe, () => media.matches);
}

const LOW = `(max-height: ${LOW_WINDOW}px)`;

/** A window with little height: a phone on its side */
export const useLowWindow = mediaHook(LOW);

/** Less still: on its side with the browser's own bars above */
export const useVeryLowWindow = mediaHook("(max-height: 360px)");

/** A phone either way up, or a window as small */
export const useSmallWindow = mediaHook(`(max-width: ${WHOLE_KEYBOARD_WIDTH}px), ${LOW}`);
