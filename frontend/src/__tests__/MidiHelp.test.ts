import { describe, it, expect } from "vitest";
import { midiPlatform, noWebMidiHelp } from "../utils/midiHelp";

const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36";
const WIN =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36";

describe("MIDI help", () => {
  it("tells an iPad from a Mac by its touch screen", () => {
    expect(midiPlatform(MAC, 0)).toBe("mac");
    expect(midiPlatform(MAC, 5)).toBe("ipad");
    expect(midiPlatform(WIN, 0)).toBe("windows");
    expect(midiPlatform("Mozilla/5.0 (Linux; Android 14)", 5)).toBe("android");
  });

  it("sends an iPad to a Web MIDI browser, and a computer to Chrome", () => {
    expect(noWebMidiHelp("ipad")).toMatch(/MIDIWeb/);
    expect(noWebMidiHelp("mac")).toMatch(/Chrome/);
  });
});
