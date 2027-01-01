import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mesh, Sprite } from "three";
import { DIP, KEY, KEY_LENGTH, keyCentre } from "../hands/geometry";
import { planHands } from "../hands/plan";
import { WHOLE_KEYBOARD_WIDTH } from "../utils/keyboardSize";
import { fakeCanvas, stubPage } from "./fakePage";

vi.mock("three", async (original) => ({
  ...(await original<typeof import("three")>()),
  WebGLRenderer: class {
    domElement = fakeCanvas();
    shadowMap = {};
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose() {}
  },
}));
vi.mock("../components/Hands/handMesh", async () => {
  const { Group } = await import("three");
  class HandMesh {
    group = new Group();
    pose() {}
    dispose() {}
    static load = () => Promise.resolve(new HandMesh());
  }
  return { HandMesh };
});

const { Keyboard3DScene } = await import("../components/PianoKeyboard/Keyboard3DScene");
const { KeyboardMesh } = await import("../components/PianoKeyboard/keyboardMesh");

const BLACK = [1, 3, 6, 8, 10];
const ALL = Array.from({ length: 88 }, (_, i) => 21 + i);

function scene(width: number, height: number) {
  const s = new Keyboard3DScene({ append() {} } as unknown as HTMLElement);
  s.setSize(width, height);
  return s;
}
/** Quick notes in both hands around middle C, two seconds of them */
const song = planHands(
  [0, 2, 4, 5].flatMap((step, i) => [
    { midi: 48 + step, start: i / 2, end: i / 2 + 0.4, hand: "left" as const, finger: null },
    { midi: 76 + step, start: i / 2, end: i / 2 + 0.4, hand: "right" as const, finger: null },
  ])
);

beforeEach(stubPage);
afterEach(() => vi.unstubAllGlobals());

describe("the 3D keyboard", () => {
  /** The key found at the middle of each key's back part, where all 88 are side by side */
  const found = (s: ReturnType<typeof scene>, width: number, y: number, midis = ALL) => {
    const { left, span } = s.windowAt(0);
    return midis.map((m) => s.keyAt(((keyCentre(m) - left) / span) * width, y));
  };

  it("finds the key under a finger, all 88 of them", () => {
    const s = scene(1180, 150);
    const black = ALL.filter((m) => BLACK.includes(m % 12));
    expect(found(s, 1180, 10, black)).toEqual(black);
    const white = ALL.filter((m) => !BLACK.includes(m % 12));
    expect(found(s, 1180, 125, white)).toEqual(white);
  });

  it("shows the whole keyboard on a wide screen, and follows the hands on a phone", async () => {
    const wide = scene(WHOLE_KEYBOARD_WIDTH, 200);
    wide.setPlan(song);
    await wide.setHands(true);
    expect(wide.windowAt(0)).toEqual({ left: 0, span: 52 });

    const phone = scene(390, 160);
    phone.setPlan(song);
    expect(phone.windowAt(0).span).toBe(52); // no hands yet
    await phone.setHands(true);
    const { left, span } = phone.windowAt(1);
    expect(span).toBeLessThan(52);
    expect(left).toBeLessThan(keyCentre(48));
    expect(left + span).toBeGreaterThan(keyCentre(81));
    // ... where a touch still finds the right key
    expect(found(phone, 390, 125, [60, 62, 64])).toEqual([60, 62, 64]);
  });

  it("presses the keys with the hands, and lets them up", async () => {
    const set = vi.spyOn(KeyboardMesh.prototype, "set");
    const s = scene(390, 160);
    s.setPlan(song);
    await s.setHands(true);
    /** How far down each key is drawn at a moment of the song */
    const down = (t: number) => {
      set.mockClear();
      s.render(t);
      const last = new Map(set.mock.calls.map(([midi, travel]) => [midi, travel]));
      return [...last].filter(([, travel]) => travel > 0.9).map(([midi]) => midi);
    };
    expect(down(0.2).sort()).toEqual([48, 76]);
    expect(down(0.7).sort()).toEqual([50, 78]);
    expect(down(3)).toEqual([]);
    set.mockRestore();
  });

  it("shows a finger number over each finger of the hands that are there", async () => {
    const s = scene(390, 160);
    s.setPlan(song);
    s.setNumbers(true, { left: "#111111", right: "#222222" });
    const shown = () => {
      s.render(0.2);
      const inside = (s as unknown as { scene: { children: Sprite[] } }).scene.children;
      return inside.filter((o) => o.isSprite && o.visible).length;
    };
    expect(shown()).toBe(0);
    await s.setHands(true);
    expect(shown()).toBe(10);
    s.setNumbers(false, { left: "#111111", right: "#222222" });
    expect(shown()).toBe(0);
  });
});

describe("a key of the 3D keyboard", () => {
  /** The part of a key that turns */
  const hinge = (k: InstanceType<typeof KeyboardMesh>, midi: number) => k.group.children[midi - 21];

  it("goes down at the front by the depth of a real one", () => {
    const k = new KeyboardMesh();
    k.set(60, 1, { color: "#ff0000", kind: "on" });
    const { x } = hinge(k, 60)!.rotation;
    expect(Math.sin(x) * KEY_LENGTH).toBeCloseTo(DIP);
    k.set(60, 0, null);
    expect(hinge(k, 60)!.rotation.x).toBe(0);
    k.set(20, 1, null); // not a key: nothing happens
  });

  it("shares one picture among keys that look alike", () => {
    const k = new KeyboardMesh();
    const picture = (midi: number) => {
      const [top] = (hinge(k, midi)!.children[0] as Mesh).material as { map?: unknown }[];
      return top!.map;
    };
    expect(picture(60)).toBe(picture(62));
    expect(picture(60)).not.toBe(picture(61));
  });

  it("keeps its name and finger in shape when the keyboard is shortened", () => {
    const k = new KeyboardMesh();
    k.setFace(60, { label: "C4", badge: { text: "1", color: "#336699" } });
    k.setView(0.5, 20);
    const [, label, badge] = hinge(k, 60)!.children;
    for (const text of [label, badge]) {
      expect(text!.visible).toBe(true);
      expect(text!.scale.y * k.group.scale.z).toBeCloseTo(text!.scale.x);
      expect(text!.scale.x).toBeLessThanOrEqual(KEY);
    }
    k.setFace(60, { label: "", badge: null });
    expect([label!.visible, badge!.visible]).toEqual([false, false]);
  });
});
