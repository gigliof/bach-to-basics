import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NoteEvent } from "@bach-to-basics/shared";
import type { Container, FillGradient, Graphics, Text } from "./fakePixi";
import { stubPage } from "./fakePage";

vi.mock("pixi.js/unsafe-eval", () => ({}));
vi.mock("pixi.js", () => import("./fakePixi"));

const { PianoKeyboard } = await import("../components/PianoKeyboard/PianoKeyboard");
type Options = ConstructorParameters<typeof PianoKeyboard>[1];

const COLORS = { leftHand: "#111111", rightHand: "#222222", unknown: "#333333" };

async function piano(more: Partial<Options> = {}) {
  const keyboard = new PianoKeyboard({} as HTMLCanvasElement, {
    width: 520, // a white key is 10 wide
    height: 100,
    noteLabelMode: "none",
    pianoTheme: "white",
    showFingering: true,
    showHandColors: true,
    flats: 0,
    customColors: COLORS,
    ...more,
  });
  await keyboard.init({} as HTMLCanvasElement);
  return keyboard;
}
type Piano = Awaited<ReturnType<typeof piano>>;

/** What's on the stage for one key */
function key(p: Piano, midi: number) {
  const [root] = p.app.stage.children as unknown as Container[];
  const [whites, blacks] = root!.children;
  const isBlack = [1, 3, 6, 8, 10].includes(midi % 12);
  let index = 0;
  for (let m = 21; m < midi; m++) if ([1, 3, 6, 8, 10].includes(m % 12) === isBlack) index++;
  const box = (isBlack ? blacks! : whites!).children[index]!;
  const [shape, label, badge] = box.children as [Graphics, Text, Container];
  const fill = shape.all("fill")[0]![0] as FillGradient;
  return {
    box,
    label,
    badge,
    finger: badge.visible ? (badge.children[1] as Text).text : null,
    /** The main colour of the key */
    color: fill.options.colorStops[isBlack ? 1 : 2]!.color,
    down: box.y > 0,
  };
}
const note = (midi: number, hand: NoteEvent["hand"]) => ({ midi, hand, finger: 1 }) as NoteEvent;

beforeEach(stubPage);
afterEach(() => vi.unstubAllGlobals());

describe("the flat keyboard", () => {
  it("has 52 white keys side by side, and 36 black ones between them", async () => {
    const p = await piano();
    const [whites, blacks] = (p.app.stage.children[0] as unknown as Container).children;
    expect(whites!.children.map((k) => k.x)).toEqual(Array.from({ length: 52 }, (_, i) => i * 10));
    expect(blacks!.children).toHaveLength(36);
    expect(key(p, 61).box.x + 2.9).toBeCloseTo(240); // C#4: between C4 and D4
  });

  it("puts a key down in the colour of the hand that plays it, and up again", async () => {
    const p = await piano();
    const rest = key(p, 60).color;
    p.noteOn(note(60, "left"), "playback");
    p.noteOn(note(61, "right"), "playback");
    p.noteOn(note(64, "unknown"), "playback");
    expect(key(p, 60)).toMatchObject({ color: 0x111111, down: true });
    expect(key(p, 61)).toMatchObject({ color: 0x222222, down: true });
    expect(key(p, 64)).toMatchObject({ color: 0x333333, down: true });
    p.noteOff(note(60, "left"), "playback");
    expect(key(p, 60)).toMatchObject({ color: rest, down: false });
  });

  it("holds a key down until both the song and the player let it go", async () => {
    const p = await piano();
    p.noteOn(note(60, "left"), "playback");
    p.inputNoteOn(60);
    p.noteOff(note(60, "left"), "playback");
    expect(key(p, 60).down).toBe(true);
    p.inputNoteOff(60);
    expect(key(p, 60).down).toBe(false);
  });

  it("changes the colour of a key that's down with the setting", async () => {
    const p = await piano();
    p.noteOn(note(60, "left"), "playback");
    p.setOptions({ showHandColors: false });
    expect(key(p, 60).color).toBe(0x333333);
  });

  it("names the keys chosen, black ones by sharp or flat", async () => {
    const p = await piano({ noteLabelMode: "all" });
    const name = (midi: number) => {
      const { label } = key(p, midi);
      return label.visible ? label.text : "";
    };
    expect([60, 61, 62].map(name)).toEqual(["C", "C#", "D"]);
    p.setOptions({ flats: 0b111111111111 });
    expect(name(61)).toMatch(/^D/);
    p.setOptions({ noteLabelMode: "c_only" });
    expect([60, 61, 62, 72].map(name)).toEqual(["C4", "", "", "C5"]);
  });

  it("shows the fingers asked for, also after a new size, and hides them in Settings", async () => {
    const p = await piano();
    p.setFingerCues(new Map([[60, { finger: 1, hand: "right" }]]) as never);
    expect(key(p, 60).finger).toBe("1");
    p.resize(1040, 100);
    expect(key(p, 60).finger).toBe("1");
    p.setOptions({ showFingering: false });
    expect(key(p, 60).finger).toBeNull();
    p.setOptions({ showFingering: true });
    p.setFingerCues(new Map([[62, { finger: 2, hand: "right" }]]) as never);
    expect([key(p, 60).finger, key(p, 62).finger]).toEqual([null, "2"]);
  });

  it("plays under the pointer, also when it's dragged along the keys", async () => {
    const heard: string[] = [];
    const p = await piano({
      onKeyPress: (m) => heard.push(`+${m}`),
      onKeyRelease: (m) => heard.push(`-${m}`),
    });
    key(p, 60).box.emit("pointerover");
    expect(heard).toEqual([]);
    key(p, 60).box.emit("pointerdown");
    key(p, 60).box.emit("pointerout");
    key(p, 62).box.emit("pointerover");
    const up = vi.mocked(window.addEventListener).mock.calls.find(([e]) => e === "pointerup")!;
    (up[1] as (e: object) => void)({ button: 0 });
    key(p, 64).box.emit("pointerover");
    expect(heard).toEqual(["+60", "-60", "+62", "-62"]);
  });

  it("lets everything go on reset", async () => {
    const p = await piano();
    p.noteOn(note(60, "left"), "playback");
    p.inputNoteOn(62);
    p.reset();
    expect([key(p, 60).down, key(p, 62).down]).toEqual([false, false]);
  });
});
