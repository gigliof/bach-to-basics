/** The little of a web page that the keyboards need to be made without one */
import { vi } from "vitest";

/** A canvas that takes whatever is drawn on it */
export function fakeCanvas() {
  const own: Record<string | symbol, unknown> = {};
  const context = new Proxy(own, {
    get: (_, name) => own[name] ?? (() => ({ addColorStop() {} })),
  });
  return { width: 0, height: 0, style: {}, getContext: () => context, remove() {} };
}

/** Call vi.unstubAllGlobals() when done */
export function stubPage() {
  vi.stubGlobal("window", {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal("document", { createElement: fakeCanvas });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
}
