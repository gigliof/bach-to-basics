import { describe, expect, it } from "vitest";
import { KEY_LOOKS, type PianoTheme } from "../components/PianoKeyboard/keyLooks";

/** WCAG relative luminance of "#rrggbb" */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

describe.each(Object.keys(KEY_LOOKS) as PianoTheme[])("key look: %s", (theme) => {
  const { natural, sharp, label, sharpLabel } = KEY_LOOKS[theme];
  it("has note names that can be read", () => {
    expect(contrast(label, natural[1])).toBeGreaterThan(4);
    expect(contrast(sharpLabel, sharp[2])).toBeGreaterThan(4);
  });
  it("tells the sharps from the naturals", () => {
    expect(contrast(sharp[1], natural[1])).toBeGreaterThan(4);
  });
});
