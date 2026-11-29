import { describe, expect, it } from "vitest";
import { shortDeviceName } from "../utils/deviceName";

describe("shortDeviceName", () => {
  it("drops generic trailing words", () => {
    expect(shortDeviceName("FP-90X MIDI 1 Bluetooth")).toBe("FP-90X");
    expect(shortDeviceName("FP-90X Bluetooth")).toBe("FP-90X");
    expect(shortDeviceName("Roland Digital Piano MIDI 1")).toBe("Roland Digital Piano");
    expect(shortDeviceName("Keystation 49 MK3 USB MIDI")).toBe("Keystation 49 MK3");
    expect(shortDeviceName("Some Synth Port 2")).toBe("Some Synth");
  });

  it("keeps names whose last word isn't generic", () => {
    expect(shortDeviceName("USB MIDI Interface")).toBe("USB MIDI Interface");
    expect(shortDeviceName("Yamaha P-125")).toBe("Yamaha P-125");
  });

  it("never returns an empty or meaningless name", () => {
    expect(shortDeviceName("MIDI 1")).toBe("MIDI 1");
    expect(shortDeviceName("Bluetooth")).toBe("Bluetooth");
    expect(shortDeviceName("  FP-30X  ")).toBe("FP-30X");
  });
});
