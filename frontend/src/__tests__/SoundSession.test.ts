import { afterEach, describe, expect, it, vi } from "vitest";
import { soundIsFor } from "../utils/soundSession";

describe("what the page's sound is for", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is playback, so an iPhone's silent switch leaves it alone, or listening too", () => {
    const audioSession = { type: "auto" };
    vi.stubGlobal("navigator", { audioSession });
    soundIsFor("playback");
    expect(audioSession.type).toBe("playback");
    soundIsFor("auto");
    expect(audioSession.type).toBe("auto");
  });

  it("is left to the browsers that don't ask", () => {
    vi.stubGlobal("navigator", {});
    expect(() => soundIsFor("playback")).not.toThrow();
  });
});
