import { endLoopsOnLostContexts } from "./lostContext";

/**
 * A canvas of its own for each PixiJS app. Destroying the app ends the canvas's
 * WebGL context for good, and PixiJS started again on that canvas (as Fast
 * Refresh does when it runs the effects again) can't draw on it any more.
 */
export function mountCanvas(host: HTMLElement): HTMLCanvasElement {
  endLoopsOnLostContexts();
  const canvas = document.createElement("canvas");
  Object.assign(canvas.style, { display: "block", width: "100%", height: "100%" });
  host.appendChild(canvas);
  return canvas;
}
