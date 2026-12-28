/**
 * The light where a falling note meets its key (Settings > Impact effect).
 *
 * Everything is a soft picture that is moved, tinted and faded, and every
 * position is worked out from the time since it began, so it looks the same at
 * 60 and 120 frames a second. In real time (milliseconds), whatever the speed
 * of the song: it finishes its fade when the song pauses or waits.
 */
import { Container, Sprite, Texture } from "pixi.js";
import type { ImpactStyle } from "../../store/useAppStore";
import { mixColor } from "../../utils/colorUtils";

// ── How things move ───────────────────────────────────────────────────────────
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

const ATTACK = 70;
/** A held note settles at this much of its first light */
const HELD = 0.4;
const SETTLE = 200;
const RELEASE = 170;
/** The shortest a note shines before it fades */
const SHORTEST = 110;
const RING = 700;
const GONE = 0.01;

/** Light of a note struck `age` ago and let go `since` ago (null: still held) */
export function glowLevel(age: number, since: number | null): number {
  const held = HELD + (1 - HELD) * Math.exp(-Math.max(0, age - ATTACK) / SETTLE);
  return (
    smooth(age / ATTACK) * held * (since === null ? 1 : Math.exp(-Math.max(0, since) / RELEASE))
  );
}

export interface Mote {
  x: number;
  y: number;
  /** Pixels per second at the start */
  vx: number;
  vy: number;
  /** How fast the air slows it down, per second */
  drag: number;
  gravity: number;
  size: number;
  alpha: number;
  life: number;
  /** When it sets off */
  born: number;
}

/** Where a mote is `age` ms after setting off, and how it looks */
export function moteAt(m: Mote, age: number) {
  const t = age / 1000;
  const reach = (1 - Math.exp(-m.drag * t)) / m.drag;
  const p = clamp01(age / m.life);
  return {
    x: m.x + m.vx * reach,
    y: m.y + m.vy * reach + (m.gravity * t * t) / 2,
    // In quickly, out slowly
    alpha: m.alpha * smooth(p / 0.12) * (1 - smooth((p - 0.12) / 0.88)),
    size: m.size * (1 - 0.45 * p),
  };
}

const between = (from: number, to: number) => from + Math.random() * (to - from);

/** Motes thrown left and right from a key `width` wide */
export function burst(x: number, y: number, width: number, now: number): Mote[] {
  const reach = Math.min(1.6, Math.max(0.75, width / 22));
  return Array.from({ length: 12 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return {
      x: x + side * width * between(0.3, 0.5),
      y: y - between(0, 3),
      vx: side * between(50, 260) * reach,
      vy: -between(30, 170) * reach,
      drag: 4.2,
      gravity: 45,
      size: between(2.2, 4.6) * reach,
      alpha: between(0.55, 0.95),
      life: between(520, 950),
      born: now + between(0, 45),
    };
  });
}

/** A speck left behind at the side of a falling note */
export function speck(x: number, y: number, width: number, now: number): Mote {
  const side = Math.random() < 0.5 ? -1 : 1;
  return {
    x: x + side * width * 0.5,
    y,
    vx: side * between(8, 34),
    vy: between(10, 45),
    drag: 1.4,
    gravity: 0,
    size: between(1.6, 3.4),
    alpha: between(0.35, 0.75),
    life: between(900, 1600),
    born: now,
  };
}

// ── What is drawn ─────────────────────────────────────────────────────────────
const MAX_GLOWS = 60;
const MAX_MOTES = 260;
/** Specks a second beside each falling note, when there are few */
const SPECKS = 9;

interface Glow {
  id: string;
  midi: number;
  born: number;
  released: number | null;
  halo: Sprite;
  core: Sprite;
  ring: Sprite | null;
}

/** Where a key is on the canvas now: its middle and its width */
export type KeyPlace = (midi: number) => { x: number; width: number };

export class ImpactEffects {
  /** Drawn behind the notes, and in front of them */
  readonly behind = new Container();
  readonly front = new Container();
  darkMode = true;
  /** The line where the notes meet the keys */
  lineY = 0;
  private readonly soft = picture(128, drawSoft);
  private readonly ringPicture = picture(256, drawRing);
  private glows: Glow[] = [];
  private motes: { mote: Mote; sprite: Sprite }[] = [];
  private readonly spare: Sprite[] = [];
  /** Part of a speck still owed, so few notes get theirs too */
  private owed = 0;

  constructor(private readonly place: KeyPlace) {}

  get active() {
    return this.glows.length > 0 || this.motes.length > 0;
  }

  /** A note reaches its key */
  strike(id: string, midi: number, color: number, style: ImpactStyle, now: number) {
    if (style !== "bloom" && style !== "side") return;
    if (this.glows.length >= MAX_GLOWS) this.dropGlow(this.glows.shift()!);
    const light = mixColor(color, 0xffffff, this.darkMode ? 0.6 : 0.3);
    this.glows.push({
      id,
      midi,
      born: now,
      // The motes are the show there: the light only starts them off
      released: style === "side" ? now + SHORTEST : null,
      halo: this.sprite(this.behind, this.soft, color),
      core: this.sprite(this.front, this.soft, light),
      ring: style === "bloom" ? this.sprite(this.behind, this.ringPicture, color) : null,
    });
    if (style !== "side") return;
    const { x, width } = this.place(midi);
    for (const mote of burst(x, this.lineY, width, now)) this.addMote(mote, color);
  }

  /** The note ends: its light fades */
  release(id: string, now: number) {
    for (const g of this.glows) if (g.id === id) g.released ??= Math.max(now, g.born + SHORTEST);
  }

  releaseAll(now: number) {
    for (const g of this.glows) g.released ??= Math.max(now, g.born + SHORTEST);
  }

  /** As if the note hadn't reached its key yet */
  takeBack(id: string) {
    this.glows = this.glows.filter((g) => {
      if (g.id === id) this.dropGlow(g);
      return g.id !== id;
    });
  }

  /** Specks beside the notes still falling, for the `ms` that went by */
  trail(
    bars: { x: number; width: number; top: number; bottom: number; color: number }[],
    ms: number,
    now: number
  ) {
    if (!bars.length) return;
    this.owed += Math.min(bars.length * SPECKS, MAX_MOTES * 0.7) * (ms / 1000);
    for (; this.owed >= 1; this.owed--) {
      const bar = bars[Math.floor(Math.random() * bars.length)];
      const top = Math.max(0, bar.top);
      if (bar.bottom <= top) continue;
      this.addMote(speck(bar.x, between(top, bar.bottom), bar.width, now), bar.color);
    }
  }

  /** Move everything to where it is now */
  frame(now: number) {
    this.glows = this.glows.filter((g) => {
      const age = now - g.born;
      const since = g.released === null ? null : now - g.released;
      const level = glowLevel(age, since);
      if (since !== null && since > 0 && level < GONE && age > RING) {
        this.dropGlow(g);
        return false;
      }
      this.poseGlow(g, age, level);
      return true;
    });
    this.motes = this.motes.filter(({ mote, sprite }) => {
      const age = now - mote.born;
      if (age >= mote.life) {
        this.recycle(sprite);
        return false;
      }
      sprite.visible = age >= 0;
      if (!sprite.visible) return true;
      const { x, y, alpha, size } = moteAt(mote, age);
      sprite.position.set(x, y);
      sprite.alpha = alpha;
      sprite.width = sprite.height = size * 4; // the picture fades out well inside its edge
      return true;
    });
  }

  private poseGlow({ midi, halo, core, ring }: Glow, age: number, level: number) {
    const { x, width } = this.place(midi);
    const open = 1 - Math.exp(-age / 130);
    halo.visible = core.visible = true;
    halo.position.set(x, this.lineY);
    halo.width = width * (2.4 + 2.4 * open);
    halo.height = width * (2.6 + 2.8 * open);
    halo.alpha = level * (this.darkMode ? 0.75 : 0.6);
    core.position.set(x, this.lineY);
    core.width = width * (1.5 + 0.5 * open);
    core.height = width * 0.9;
    core.alpha = level * 0.9;
    if (!ring) return;
    const p = clamp01(age / RING);
    ring.visible = p < 1;
    ring.position.set(x, this.lineY);
    ring.width = ring.height = width * (1 + 5 * (1 - (1 - p) ** 3));
    ring.alpha = 0.35 * smooth(p / 0.12) * (1 - p) ** 2;
  }

  private addMote(mote: Mote, color: number) {
    if (this.motes.length >= MAX_MOTES) this.recycle(this.motes.shift()!.sprite);
    const tint = this.darkMode ? mixColor(color, 0xffffff, 0.25) : color;
    const sprite = this.sprite(this.front, this.soft, tint);
    this.motes.push({ mote, sprite });
  }

  private sprite(layer: Container, texture: Texture, tint: number): Sprite {
    const s = this.spare.pop() ?? new Sprite();
    s.texture = texture;
    s.anchor.set(0.5);
    s.tint = tint;
    s.visible = false; // until frame() puts it in its place
    layer.addChild(s);
    return s;
  }

  private recycle(s: Sprite) {
    s.removeFromParent();
    this.spare.push(s);
  }

  private dropGlow({ halo, core, ring }: Glow) {
    this.recycle(halo);
    this.recycle(core);
    if (ring) this.recycle(ring);
  }

  clear() {
    for (const g of this.glows) this.dropGlow(g);
    for (const { sprite } of this.motes) this.recycle(sprite);
    this.glows = [];
    this.motes = [];
    this.owed = 0;
  }

  destroy() {
    this.clear();
    for (const s of this.spare) s.destroy();
    this.soft.destroy(true);
    this.ringPicture.destroy(true);
  }
}

/** A white picture, tinted when it's shown */
function picture(size: number, draw: (g: CanvasRenderingContext2D, half: number) => void): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, size / 2);
  return Texture.from(canvas);
}

function fillRadial(g: CanvasRenderingContext2D, half: number, alphaAt: (r: number) => number) {
  const light = g.createRadialGradient(half, half, 0, half, half, half);
  for (let i = 0; i <= 24; i++)
    light.addColorStop(i / 24, `rgba(255,255,255,${alphaAt(i / 24).toFixed(3)})`);
  g.fillStyle = light;
  g.fillRect(0, 0, half * 2, half * 2);
}

const drawSoft = (g: CanvasRenderingContext2D, half: number) =>
  fillRadial(g, half, (r) => Math.exp(-r * r * 6) * (1 - smooth((r - 0.7) / 0.3)));

const drawRing = (g: CanvasRenderingContext2D, half: number) =>
  fillRadial(g, half, (r) => Math.exp(-(((r - 0.72) / 0.1) ** 2)) * (1 - smooth((r - 0.9) / 0.1)));
