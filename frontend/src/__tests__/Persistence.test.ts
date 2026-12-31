import { describe, expect, it, vi } from "vitest";
import type { MusicDocument } from "@bach-to-basics/shared";
import { DEFAULT_SETTINGS, type AppSettings } from "../store/useAppStore";
import { CHOICES } from "../store/settingsLimits";
import {
  clearAllData,
  isRestorable,
  mergeStoredSettings,
  serializeSettings,
} from "../store/persistence";

const defaults = {
  theme: "dark",
  showFingering: false,
  viewportSeconds: 4,
  instrument: "grand",
  activeHands: new Set(["left", "right"]),
  handVolume: { left: 1, right: 1 },
  speedTrainer: { enabled: false, startPct: 60, endPct: 100, stepPct: 5, currentPct: 60 },
} as unknown as AppSettings;

const roundTrip = (s: AppSettings) =>
  mergeStoredSettings(JSON.parse(JSON.stringify(serializeSettings(s))), defaults);

describe("settings persistence", () => {
  it("round-trips changed settings, including Sets and nested objects", () => {
    const changed = {
      ...defaults,
      showFingering: true,
      viewportSeconds: 6,
      instrument: "harpsichord",
      activeHands: new Set(["right"]),
      handVolume: { left: 0, right: 0.5 },
    } as AppSettings;
    const back = roundTrip(changed);
    expect(back.showFingering).toBe(true);
    expect(back.viewportSeconds).toBe(6);
    expect(back.instrument).toBe("harpsichord");
    expect(back.activeHands).toEqual(new Set(["right"]));
    expect(back.handVolume).toEqual({ left: 0, right: 0.5 });
  });

  it("doesn't store the theme (it keeps its own key and OS default)", () => {
    expect(serializeSettings(defaults)).not.toHaveProperty("theme");
    expect(mergeStoredSettings({ theme: "light" }, defaults).theme).toBe("dark");
  });

  it("falls back to defaults for wrong types and ignores unknown keys", () => {
    const back = mergeStoredSettings(
      {
        showFingering: "yes",
        viewportSeconds: null,
        activeHands: "left",
        removedSetting: 42,
        handVolume: { left: "loud", right: 0.3, extra: 1 },
      },
      defaults
    );
    expect(back.showFingering).toBe(false);
    expect(back.viewportSeconds).toBe(4);
    expect(back.activeHands).toEqual(new Set(["left", "right"]));
    expect(back).not.toHaveProperty("removedSetting");
    expect(back.handVolume).toEqual({ left: 1, right: 0.3 });
  });

  it("adds settings that didn't exist when the user last saved", () => {
    const back = mergeStoredSettings({ showFingering: true }, defaults);
    expect(back.speedTrainer).toEqual(defaults.speedTrainer);
  });

  it("only takes values the app can work with: others would stop it at every start", () => {
    for (const [key, def] of Object.entries(DEFAULT_SETTINGS)) {
      if (key === "theme") continue;
      const bad =
        typeof def === "string"
          ? ["nope", "constructor", "__proto__", "<img>"]
          : typeof def === "number"
            ? [1e9, -1e9, 1e308]
            : def instanceof Set
              ? [[], ["nope"]]
              : typeof def === "object"
                ? [1e9, -1, "url(x)"].map((v) =>
                    Object.fromEntries(
                      Object.keys(def)
                        .filter((k) => k !== "enabled")
                        .map((k) => [k, v])
                    )
                  )
                : ["yes"];
      for (const value of bad)
        expect(mergeStoredSettings({ [key]: value }, DEFAULT_SETTINGS), key).toEqual(
          DEFAULT_SETTINGS
        );
    }
  });

  it("keeps every default, and every choice there is", () => {
    const same = JSON.parse(JSON.stringify(serializeSettings(DEFAULT_SETTINGS)));
    const other = { ...DEFAULT_SETTINGS, volume: 0.1, noteStyle: "clean" } as AppSettings;
    expect(mergeStoredSettings(same, other)).toEqual(DEFAULT_SETTINGS);
    for (const [key, values] of Object.entries(CHOICES))
      for (const value of Object.keys(values))
        expect(mergeStoredSettings({ [key]: value }, DEFAULT_SETTINGS)).toHaveProperty(key, value);
  });

  it("ignores garbage", () => {
    expect(mergeStoredSettings(null, defaults)).toBe(defaults);
    expect(mergeStoredSettings([1, 2], defaults)).toBe(defaults);
  });
});

describe("last song", () => {
  it("only remembers fully imported songs", () => {
    expect(isRestorable(null)).toBe(false);
    expect(isRestorable({ notes: [] } as unknown as MusicDocument)).toBe(false);
    expect(isRestorable({ notes: [{}] } as unknown as MusicDocument)).toBe(true);
  });
});

describe("clearAllData", () => {
  it("leaves alone what other projects keep on the same site", async () => {
    const own = "https://me.example/bach-to-basics/";
    const names = [
      "smplr-samples",
      "listening",
      `workbox-precache-v2-${own}`,
      "workbox-precache-v2-https://me.example/other/",
      "other-project",
    ];
    const deleted: string[] = [];
    const gone: string[] = [];
    const worker = (scope: string) => ({ scope, unregister: async () => gone.push(scope) });
    vi.stubEnv("BASE_URL", "/bach-to-basics/");
    vi.stubGlobal("window", {
      location: { origin: "https://me.example" },
      localStorage: { length: 0, key: () => null, removeItem: () => {} },
    });
    vi.stubGlobal("caches", {
      keys: async () => names,
      delete: async (name: string) => deleted.push(name),
    });
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistrations: async () => [worker(own), worker("https://me.example/other/")],
      },
    });
    await clearAllData();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(deleted).toEqual(names.slice(0, 3));
    expect(gone).toEqual([own]);
  });
});
