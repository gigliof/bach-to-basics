import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NoteEvent } from "@bach-to-basics/shared";
import type { Container, Graphics, Text } from "./fakePixi";
import { stubPage } from "./fakePage";
import { setKeyWindow } from "../utils/keyWindow";

const { effects } = vi.hoisted(() => ({
  effects: { strike: vi.fn(), release: vi.fn(), releaseAll: vi.fn(), takeBack: vi.fn() },
}));
vi.mock("pixi.js/unsafe-eval", () => ({}));
vi.mock("pixi.js", () => import("./fakePixi"));
vi.mock("../components/FallingNotes/impactEffects", async () => {
  const { Container } = await import("./fakePixi");
  return {
    ImpactEffects: class {
      behind = new Container();
      front = new Container();
      strike = effects.strike;
      release = effects.release;
      releaseAll = effects.releaseAll;
      takeBack = effects.takeBack;
      clear() {}
      destroy() {}
    },
  };
});

const { FallingNotesRenderer } = await import("../components/FallingNotes/FallingNotesRenderer");
type Options = ConstructorParameters<typeof FallingNotesRenderer>[0];

const note = (id: string, midi: number, start: number, end: number, more = {}): NoteEvent =>
  ({
    id,
    midi,
    startSeconds: start,
    endSeconds: end,
    hand: "right",
    finger: null,
    ...more,
  }) as NoteEvent;

/** 100 pixels a second; a white key is 10 wide */
async function stage(more: Partial<Options> = {}) {
  const renderer = new FallingNotesRenderer({
    width: 520,
    height: 404,
    viewportSeconds: 4.04,
    showFingering: false,
    showHandColors: true,
    flats: 0,
    noteFilter: "all",
    colorTheme: "cascade",
    ...more,
  });
  await renderer.init({} as HTMLCanvasElement);
  return renderer;
}
type Renderer = Awaited<ReturnType<typeof stage>>;

const everything = (c: Container): Container[] => [c, ...c.children.flatMap(everything)];
/** The texts on the stage now, from top to bottom */
const texts = (r: Renderer) => {
  const seen = (c: Container): Container[] => (c.visible ? [c, ...c.children.flatMap(seen)] : []);
  return seen(r.app.stage as unknown as Container)
    .filter((c): c is Text => "text" in c && !!(c as Text).text)
    .map((t) => ({ text: t.text, y: t.y }));
};
/** The thin lines across the stage */
const lines = (r: Renderer) =>
  everything(r.app.stage as unknown as Container)
    .filter((c): c is Graphics => "drawn" in c)
    .flatMap((g) => g.all("rect"))
    .filter(([x, , w]) => x === 0 && w === 520)
    .map(([, y, , h]) => ({ y, h }));
const at = (r: Renderer, x: number, y: number) => r.noteAt(x, y);

beforeEach(() => {
  stubPage();
  vi.clearAllMocks();
});
afterEach(() => {
  setKeyWindow(null);
  vi.unstubAllGlobals();
});

describe("the falling notes", () => {
  it("reach the keys as they start, over their own key", async () => {
    const r = await stage();
    r.addNote(note("a", 60, 2, 3), 0);
    r.tick(0); // C4 is the 24th white key; its bar is a second long
    expect(at(r, 235, 150)).toBe("a");
    expect(at(r, 235, 250)).toBeNull();
    r.tick(2);
    expect(at(r, 235, 399)).toBe("a");
    expect(at(r, 235, 290)).toBeNull();
    expect(at(r, 260, 350)).toBeNull();
  });

  it("follow the keys in view", async () => {
    const r = await stage();
    r.addNote(note("a", 60, 0, 1), 0);
    setKeyWindow(() => ({ left: 23, span: 26 })); // C4 first, twice as wide
    r.tick(0);
    expect(at(r, 10, 350)).toBe("a");
    expect(at(r, 235, 350)).toBeNull();
  });

  it("leave the stage once they're past, and come only once", async () => {
    const r = await stage();
    const a = note("a", 60, 0, 1);
    r.addNote(a, 0);
    r.addNote(a, 0);
    expect(r.noteCount).toBe(1);
    r.tick(1.5);
    expect(r.noteCount).toBe(1);
    r.tick(1.7);
    expect(r.noteCount).toBe(0);
    r.addNote(a, 1.7);
    expect(r.noteCount).toBe(0);
  });

  it("are filtered by the keys chosen", async () => {
    const r = await stage({ noteFilter: "black" });
    r.addNote(note("white", 60, 0, 1), 0);
    r.addNote(note("black", 61, 0, 1), 0);
    expect([at(r, 235, 350), at(r, 240, 350)]).toEqual(["black", "black"]);
    expect(r.noteCount).toBe(1);
  });

  it("are found by a box around them", async () => {
    const r = await stage();
    r.addNote(note("a", 60, 0, 1), 0);
    r.addNote(note("b", 72, 0, 1), 0);
    r.tick(0);
    expect(r.notesIn({ x: 200, y: 350, w: 50, h: 5 })).toEqual(["a"]);
    expect(r.notesIn({ x: 0, y: 0, w: 520, h: 404 })).toEqual(["a", "b"]);
  });

  it("show their name and finger, and whose finger it is if not the written hand's", async () => {
    const r = await stage({ fallingNotesLabelMode: "all", showFingering: true });
    r.addNote(note("a", 60, 0, 1, { finger: 1 }), 0);
    r.addNote(note("b", 64, 0, 1, { finger: 2, fingerHand: "left" }), 0);
    expect(
      texts(r)
        .map((t) => t.text)
        .sort()
    ).toEqual(["C 1", "E L2"]);
    r.setOptions({ showFingering: false });
    expect(
      texts(r)
        .map((t) => t.text)
        .sort()
    ).toEqual(["C", "E"]);
    expect(r.noteCount).toBe(2);
  });

  it("are drawn again only for an option that changed", async () => {
    const r = await stage({ darkMode: true });
    r.addNote(note("a", 60, 0, 1), 0);
    r.setOptions({ darkMode: true, colorTheme: "cascade", viewportSeconds: 4.04 });
    expect(r.noteCount).toBe(1);
    r.setOptions({ darkMode: false });
    expect(r.noteCount).toBe(0);
  });
});

describe("the effect at the keys", () => {
  it("strikes once as the note arrives, and ends with it", async () => {
    const r = await stage({ impactStyle: "glow" });
    r.addNote(note("a", 60, 1, 2), 0);
    r.tick(0.5);
    expect(effects.strike).not.toHaveBeenCalled();
    r.tick(1);
    r.tick(1.5);
    expect(effects.strike).toHaveBeenCalledTimes(1);
    expect(effects.strike.mock.calls[0]!.slice(0, 2)).toEqual(["a", 60]);
    expect(effects.release).not.toHaveBeenCalled();
    r.tick(2);
    expect(effects.release.mock.calls[0]![0]).toBe("a");
  });

  it("stays away when it's off, and in a still frame until playback starts", async () => {
    const off = await stage({ impactStyle: "off" });
    off.addNote(note("a", 60, 0, 1), 0);
    off.tick(0);
    const r = await stage({ impactStyle: "glow" });
    r.showStill([note("a", 60, 0, 1)], 0);
    expect(effects.strike).not.toHaveBeenCalled();
    r.rearmImpacts(0);
    r.tick(0);
    expect(effects.strike).toHaveBeenCalledTimes(1);
  });

  it("waits for the player in Wait", async () => {
    const r = await stage({ impactStyle: "glow" });
    r.addNote(note("a", 60, 1, 2), 0);
    r.tick(1);
    r.waitAt(1);
    expect(effects.takeBack).toHaveBeenCalledWith("a");
    r.tick(1);
    expect(effects.strike).toHaveBeenCalledTimes(2);
  });
});

describe("the guides", () => {
  it("number the bars that are in view", async () => {
    const r = await stage({ showMeasureNums: true, measureStarts: [0, 2, 4, 6, 8] });
    r.tick(2);
    expect(texts(r)).toEqual([
      { text: "2", y: 390 },
      { text: "3", y: 190 },
      { text: "4", y: -10 },
    ]);
    r.setOptions({ showMeasureNums: false });
    r.tick(2);
    expect(texts(r)).toEqual([]);
  });

  it("draw the beats, those that start a bar stronger", async () => {
    const r = await stage({ showBeatLines: true, beatStarts: [0, 1, 2, 9], measureStarts: [0, 2] });
    r.tick(0);
    expect(lines(r)).toEqual([
      { y: 400, h: 1.5 },
      { y: 300, h: 1 },
      { y: 200, h: 1.5 },
    ]);
    r.setOptions({ showBeatLines: false });
    expect(lines(r)).toEqual([]);
  });

  it("mark where the pedal goes down and comes up", async () => {
    const r = await stage({
      showSustainPedal: true,
      sustainRanges: [{ startSeconds: 1, endSeconds: 3 }],
    });
    r.tick(0);
    expect(texts(r)).toEqual([
      { text: "Ped", y: 286 },
      { text: "✱", y: 87 },
    ]);
    r.setOptions({ showSustainPedal: false });
    expect(texts(r)).toEqual([]);
  });

  it("don't stay from the song before", async () => {
    const r = await stage({
      showSustainPedal: true,
      sustainRanges: [{ startSeconds: 1, endSeconds: 3 }],
      showBeatLines: true,
      beatStarts: [0, 1],
    });
    r.tick(0);
    r.setOptions({ sustainRanges: undefined, beatStarts: [] });
    r.tick(0);
    expect(texts(r)).toEqual([]);
    expect(lines(r)).toEqual([]);
  });

  it("show the notes the pedal still holds, for three seconds at most", async () => {
    const r = await stage({
      showSustainedNotes: true,
      sustainRanges: [{ startSeconds: 0, endSeconds: 9 }],
    });
    /** The low boxes just over the keys */
    const held = () =>
      everything(r.app.stage as unknown as Container)
        .filter((c): c is Graphics => "drawn" in c)
        .flatMap((g) => g.all("roundRect"))
        .filter(([, y, , h]) => y === 388 && h === 12).length;
    r.addNote(note("a", 60, 0, 1), 0);
    r.tick(1);
    expect(held()).toBe(0);
    r.tick(1.7);
    expect(held()).toBe(1);
    r.tick(4.1);
    expect(held()).toBe(0);
  });
});
