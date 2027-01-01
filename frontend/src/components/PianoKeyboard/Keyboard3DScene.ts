/**
 * The 3D keyboard, with two drawn hands playing on it if they're on. All 88
 * keys, or on a phone, with the hands, closer and following them.
 */
import type { PianoTheme } from "./keyLooks";
import { UI_FONT, UI_FONT_SCALE } from "../../utils/uiFont";
import {
  AmbientLight,
  CanvasTexture,
  DirectionalLight,
  PCFShadowMap,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  BLACK_HEIGHT,
  BLACK_LENGTH,
  KEY,
  KEY_LENGTH,
  MIDI_MAX,
  MIDI_MIN,
  clamp,
  keyX,
} from "../../hands/geometry";
import { FINGERS, type FingerNumber, type Side } from "../../hands/kinematics";
import { keyTravel } from "../../hands/fingertips";
import { SIDES, frameAt, viewAt, type HandsPlan, type PlannedNote } from "../../hands/plan";
import { isBlackKey } from "@bach-to-basics/shared";
import { textColorOn } from "../../utils/sheetNoteLabels";
import { WHOLE_KEYBOARD_WIDTH } from "../../utils/keyboardSize";
import { ALL_KEYS, windowAround, type KeyWindow } from "../../utils/keyWindow";
import { HandMesh } from "../Hands/handMesh";
import { KeyLights } from "./keyLights";
import { KeySparks } from "./keySparks";
import { KeyboardMesh, type KeyFace, type KeyGlow } from "./keyboardMesh";

/** The camera looks down from slightly on the player's side */
const TILT = 0.13;
/** How strongly things lean away from the middle: 0 would be a flat drawing */
const PERSPECTIVE = 0.1;
/** Depth of what's in view: the keys, and room for the hands in front of them */
const DEPTH = 0.265;
/** About four octaves: closer than this the hands get too big */
const CLOSEST = 28;

/** Without hands, the front edge of the keys is this far down the canvas */
const FRONT_EDGE = 0.955;

export interface HandColors {
  left: string;
  right: string;
}

export class Keyboard3DScene {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(20, 1, 0.5, 14);
  private readonly sun = new DirectionalLight("#ffffff", 1.38);
  private readonly keyboard = new KeyboardMesh();
  private hands: Record<Side, HandMesh> | null = null;
  private handsAway = false;
  private readonly numbers = new Map<string, Sprite>();
  private numberColors: HandColors | null = null;
  private showNumbers = false;
  private plan: HandsPlan | null = null;
  /** Longest press per hand, to know how far back to look for keys still down */
  private longest: Record<Side, number> = { left: 0, right: 0 };
  private width = 1;
  private height = 1;
  private readonly lights = new KeyLights();
  private readonly sparks = new KeySparks();
  private splash = false;
  /** Where the song was when each key was last struck */
  private readonly struckAt = new Map<number, number>();
  /** When it was last drawn, and the frame asked for after that */
  private drawn = 0;
  private nextFrame = 0;
  private colorOf: (midi: number, hand: PlannedNote["hand"]) => string = () => "#8b5cf6";
  /** Keys that aren't at rest, to put back before the next frame */
  private readonly touched = new Set<number>();
  private seconds = 0;
  private readonly ray = new Raycaster();
  private disposed = false;
  private closeUp = false;
  private loading = false;

  constructor(container: HTMLElement) {
    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: true,
      ...(import.meta.env.DEV ? { preserveDrawingBuffer: true } : {}),
    });
    this.canvas = this.renderer.domElement;
    this.canvas.style.display = "block";
    this.canvas.style.touchAction = "none";
    container.append(this.canvas);
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.sun.castShadow = true;
    Object.assign(this.sun.shadow.camera, {
      left: -0.68,
      right: 0.68,
      top: 0.35,
      bottom: -0.35,
      near: 0.1,
      far: 2,
    });
    this.sun.shadow.mapSize.set(2048, 1024);
    this.sun.shadow.bias = -0.0005;
    this.scene.add(
      new AmbientLight("#ffffff", 1.9),
      this.sun,
      this.sun.target,
      this.keyboard.group,
      this.sparks.group
    );
  }

  /** Leave the hands out for now; the keys in view stay as they are with them */
  setHandsAway(away: boolean) {
    this.handsAway = away;
    this.render();
  }

  /** Come closer and follow the hands, or show the whole keyboard without them */
  async setHands(on: boolean) {
    this.closeUp = on;
    if (!on || this.hands || this.loading) return this.render();
    this.render();
    this.loading = true;
    const [left, right] = await Promise.all([HandMesh.load("left"), HandMesh.load("right")]);
    if (this.disposed) {
      left.dispose();
      right.dispose();
      return;
    }
    this.hands = { left, right };
    this.scene.add(left.group, right.group);
    this.render();
  }

  private get handsShown() {
    return !!this.hands && this.closeUp && !this.handsAway;
  }

  setSize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height);
    this.render();
  }

  setPlan(plan: HandsPlan | null) {
    this.plan = plan;
    for (const side of SIDES)
      this.longest[side] = (plan?.hands[side]?.notes ?? []).reduce(
        (most, n) => Math.max(most, n.up - n.down),
        0
      );
    this.render();
  }

  /** The part of the keyboard in view at a moment of the song */
  readonly windowAt = (seconds: number): KeyWindow => {
    if (!this.closeUp || this.width >= WHOLE_KEYBOARD_WIDTH) return ALL_KEYS;
    const closest = Math.max(CLOSEST, (DEPTH / KEY) * (this.width / this.height));
    if (!this.plan) return windowAround(keyX(64) / KEY, closest);
    const { middle, width } = viewAt(this.plan, seconds);
    return windowAround(middle / KEY, Math.max(closest, width / KEY + 5));
  };

  /** The back edge of the keys at the top, spanning exactly the keys in view */
  private aim({ left, span }: KeyWindow) {
    const half = Math.atan(PERSPECTIVE * (this.height / 820));
    const aspect = this.width / this.height;
    const x = (left + span / 2) * KEY;
    const up = (span * KEY * Math.cos(TILT + half)) / (2 * Math.sin(half) * aspect);
    const z = -KEY_LENGTH + up * Math.tan(TILT + half);
    this.camera.fov = (half * 360) / Math.PI;
    this.camera.aspect = aspect;
    this.camera.position.set(x, up, z);
    this.camera.lookAt(x, 0, z - up * Math.tan(TILT));
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    // The whole keyboard fits its height, as the flat one does
    const front = this.closeUp ? 0 : this.onKeys(0, FRONT_EDGE * this.height, 0).z;
    this.keyboard.setView((front + KEY_LENGTH) / KEY_LENGTH, this.width / span);
    this.sun.position.set(x - 0.25, 0.8, 0.25);
    this.sun.target.position.set(x, 0, -0.05);
  }

  setKeyColors(colorOf: (midi: number, hand: PlannedNote["hand"]) => string) {
    this.colorOf = colorOf;
  }

  setTheme(theme: PianoTheme) {
    this.keyboard.setTheme(theme);
    for (let midi = MIDI_MIN; midi <= MIDI_MAX; midi++) this.touched.add(midi);
  }

  /** A burst of light around each key struck */
  setSplash(on: boolean) {
    this.splash = on;
  }

  setFace(midi: number, face: KeyFace) {
    this.keyboard.setFace(midi, face);
  }

  /** The keys that are lit now */
  setLights(lights: ReadonlyMap<number, KeyGlow>) {
    this.lights.update(lights, performance.now());
  }

  /** A key was just pressed: it flashes, also if it was lit already */
  strike(midi: number) {
    this.lights.strike(midi);
    this.struckAt.set(midi, this.seconds);
  }

  /** Finger numbers above the fingertips */
  setNumbers(show: boolean, colors: HandColors) {
    this.showNumbers = show;
    if (!show) return;
    if (this.numberColors?.left === colors.left && this.numberColors.right === colors.right) return;
    this.numberColors = colors;
    this.clearNumbers();
    for (const side of SIDES) {
      for (const f of FINGERS) {
        const sprite = numberSprite(f, colors[side]);
        this.numbers.set(side + f, sprite);
        this.scene.add(sprite);
      }
    }
  }

  private clearNumbers() {
    for (const s of this.numbers.values()) {
      s.removeFromParent();
      s.material.map?.dispose();
      s.material.dispose();
    }
    this.numbers.clear();
  }

  render(seconds = this.seconds) {
    if (this.disposed) return;
    this.seconds = seconds;
    const view = this.windowAt(seconds);
    this.aim(view);
    const size = Math.min(
      KEY * 0.95,
      Math.max(NUMBER_SIZE, (NUMBER_PIXELS * view.span * KEY) / this.width)
    );

    this.drawKeys(seconds, performance.now());

    for (const side of SIDES) {
      const frame = this.plan ? frameAt(this.plan, side, seconds) : null;
      if (this.hands) {
        this.hands[side].group.visible = this.handsShown && !!frame;
        if (frame) this.hands[side].pose(frame);
      }
      for (const f of FINGERS) {
        const sprite = this.numbers.get(side + f);
        if (!sprite) continue;
        sprite.visible = this.showNumbers && this.handsShown && !!frame;
        sprite.scale.setScalar(size);
        if (frame) {
          sprite.position.copy(frame.tips[f]).add(NUMBER_OFFSET);
          sprite.position.z -= (size - NUMBER_SIZE) / 2;
        }
      }
    }
    this.renderer.render(this.scene, this.camera);
    this.drawn = performance.now();
    this.settle();
  }

  /** Keys go on moving and fading after the last event or with the song paused */
  private settle() {
    if (this.nextFrame || !this.lights.moving(this.drawn)) return;
    this.nextFrame = requestAnimationFrame(() => {
      this.nextFrame = 0;
      // Not again when the song just drew this frame
      if (performance.now() - this.drawn > 8) this.render();
      else this.settle();
    });
  }

  /** How far down the hands hold a key that sounds now; null if they don't play it */
  private travelByHand(midi: number, seconds: number): number | null {
    let travel: number | null = null;
    const from = (this.struckAt.get(midi) ?? 0) - 0.3;
    for (const side of SIDES) {
      const notes = this.handsShown ? this.plan?.hands[side]?.notes : null;
      if (!notes) continue;
      for (let i = after(notes, seconds + 0.3) - 1; i >= 0 && notes[i]!.down >= from; i--)
        if (notes[i]!.midi === midi) travel = Math.max(travel ?? 0, keyTravel(notes[i]!, seconds));
    }
    return travel;
  }

  private drawKeys(seconds: number, now: number) {
    for (const midi of this.touched) this.keyboard.set(midi, 0, null);
    this.touched.clear();
    // Keys the hands play: they move with the finger
    const byHand = new Map<number, { note: PlannedNote; down: number; lit: number }>();
    for (const side of SIDES) {
      const notes = this.handsShown ? this.plan?.hands[side]?.notes : null;
      if (!notes) continue;
      // Sorted by the moment they go down, give or take a rolled chord
      for (let i = after(notes, seconds + 0.3) - 1; i >= 0; i--) {
        const note = notes[i]!;
        if (seconds - note.down > this.longest[side] + 0.5) break;
        const down = keyTravel(note, seconds);
        const lit =
          clamp((seconds - note.down + 0.04) / 0.04, 0, 1) *
          Math.exp(-Math.max(0, seconds - note.up) / 0.11);
        const other = byHand.get(note.midi);
        if (lit > 0.01 && lit > (other?.lit ?? 0)) byHand.set(note.midi, { note, down, lit });
        else if (!other && down > 0) byHand.set(note.midi, { note, down, lit: 0 });
      }
    }

    this.sparks.clear();
    for (const [midi, look] of this.lights.looks(now)) {
      const hand = byHand.get(midi);
      byHand.delete(midi);
      // A key goes down and up with the finger that plays it, however long it sounds
      const travel =
        (look.glow.byPlayer ? null : this.travelByHand(midi, seconds)) ??
        Math.max(hand?.down ?? 0, look.travel);
      const lit = Math.max(hand?.lit ?? 0, look.lit);
      this.keyboard.set(midi, travel, look.glow, lit, look.flash);
      this.touched.add(midi);
      if (this.splash && look.glow.kind === "on")
        this.sparks.show(midi, look, this.keyboard.group.scale.z);
    }
    for (const [midi, { note, down, lit }] of byHand) {
      this.keyboard.set(midi, down, { color: this.colorOf(midi, note.hand), kind: "on" }, lit);
      this.touched.add(midi);
    }
  }

  /** The point at height `y` that's drawn at a place on the canvas (pixels) */
  private onKeys(px: number, py: number, y: number): Vector3 {
    this.ray.setFromCamera(
      new Vector2((px / this.width) * 2 - 1, 1 - (py / this.height) * 2),
      this.camera
    );
    const { origin, direction } = this.ray.ray;
    return direction
      .clone()
      .multiplyScalar((y - origin.y) / direction.y)
      .add(origin);
  }

  /** The key at a point of the canvas (pixels from its top left), or null */
  keyAt(x: number, y: number): number | null {
    const top = this.onKeys(x, y, BLACK_HEIGHT);
    const face = this.onKeys(x, y, 0);
    const blackFront = -KEY_LENGTH + BLACK_LENGTH * this.keyboard.group.scale.z;
    let found: number | null = null;
    for (let midi = MIDI_MIN; midi <= MIDI_MAX; midi++) {
      if (isBlackKey(midi)) {
        if (Math.abs(top.x - keyX(midi)) < KEY * 0.29 && top.z < blackFront) return midi;
      } else if (Math.abs(face.x - keyX(midi)) <= KEY / 2) found = midi;
    }
    return found;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.nextFrame);
    this.clearNumbers();
    this.sparks.dispose();
    this.keyboard.dispose();
    this.hands?.left.dispose();
    this.hands?.right.dispose();
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}

/** Behind and above the fingertip, over the finger's own knuckle */
const NUMBER_OFFSET = new Vector3(0, 0.03, -0.018);
/** Their size (metres), and how small they may get on the screen, up to a key's width */
const NUMBER_SIZE = 0.0135;
const NUMBER_PIXELS = 17;

function numberSprite(finger: FingerNumber, color: string): Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const g = canvas.getContext("2d")!;
  g.fillStyle = color;
  g.strokeStyle = "rgba(255,255,255,0.9)";
  g.lineWidth = 5;
  g.beginPath();
  g.arc(48, 48, 42, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = textColorOn(color);
  g.font = `700 ${58 * UI_FONT_SCALE}px ${UI_FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(String(finger), 48, 52);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(new SpriteMaterial({ map, depthTest: false, transparent: true }));
  sprite.renderOrder = 10;
  return sprite;
}

/** Index of the first note that goes down after `t` */
function after(notes: PlannedNote[], t: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid]!.down > t) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
