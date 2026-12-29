/**
 * What happens where a falling note meets its key (Settings > Impact effect),
 * in the same hand as the notes: a soft light with short round strokes (Bloom),
 * drops (Splash, saved as "side"), a small puff of smoke (Puff, saved as
 * "trail"), a low light on the key (Glow),
 * or one pen line opening around it (Ripple).
 *
 * Everything is a picture that is moved, turned and tinted, and every position
 * is worked out from the time since it began, so it looks the same at 60 and
 * 120 frames a second. In real time (milliseconds), whatever the speed of the
 * song: it finishes when the song pauses or waits.
 */
import { Container, Sprite, Texture } from "pixi.js";
import type { ImpactStyle } from "../../store/useAppStore";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
const easeOut = (v: number) => 1 - (1 - clamp01(v)) ** 3;

/** 0 to 1, by chance but always the same for the same `i` and `n` */
function chance(i: number, n: number): number {
  const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5;
  return v - Math.floor(v);
}

// ── How things move ───────────────────────────────────────────────────────────
/** The shortest a note keeps its strokes or its glow */
const SHORTEST = 110;
const OPEN = 150;
const SHUT = 160;
/** The glow comes up gently and takes its time to go */
const GLOW_IN = 180;
export const GLOW_OUT = 420;
/** The strokes around a held key are drawn anew this often, so they stay alive */
const REDRAWN = 150;
const STROKES = 5;
/** A width of key at which everything has its drawn size */
const KEY_WIDTH = 22;
const scaleFor = (width: number) => Math.min(1.6, Math.max(0.7, width / KEY_WIDTH));

/** Length of the strokes, 0 to 1, `age` after the hit and `since` the release (null: held) */
export function strokeLength(age: number, since: number | null): number {
  const settled = 0.62 + 0.38 * Math.exp(-Math.max(0, age - OPEN) / 140);
  return easeOut(age / OPEN) * settled * (since === null ? 1 : 1 - clamp01(since / SHUT));
}

/** Strength of the glow, 0 to 1: up, down a little while the note is held, then slowly out */
export function glowLevel(age: number, since: number | null): number {
  const held = 0.7 + 0.3 * Math.exp(-Math.max(0, age - GLOW_IN) / 350);
  return smooth(age / GLOW_IN) * held * (since === null ? 1 : 1 - smooth(since / GLOW_OUT));
}

/** A drop of ink, a puff or a ripple on its way */
export interface Mote {
  kind: "drop" | "puff" | "ring";
  x: number;
  y: number;
  /** A drop's speed at the start, in pixels per second; how far a puff drifts */
  vx: number;
  vy: number;
  size: number;
  life: number;
  born: number;
  /** Of a ripple: how clearly it is drawn, 0 to 1 */
  strength?: number;
}

/** How fast the air slows a drop down, per second, and how it falls */
const DRAG = 4;
const FALL = 460;

/** Where a mote is `age` ms after setting off, how big it is and which way it points */
export function moteAt(m: Mote, age: number) {
  const p = clamp01(age / m.life);
  if (m.kind === "ring") {
    // Quick at first, then ever slower and fainter, as on still water
    return {
      x: m.x,
      y: m.y,
      size: m.size * (0.3 + 0.7 * easeOut(p)),
      angle: 0,
      alpha: (m.strength ?? 1) * smooth(p * 8) * (1 - smooth((p - 0.25) / 0.75)),
    };
  }
  if (m.kind === "puff") {
    return {
      x: m.x + m.vx * easeOut(p),
      y: m.y + m.vy * p,
      size: m.size * Math.sin(Math.PI * p),
      angle: 0,
      alpha: 1,
    };
  }
  const t = age / 1000;
  const slowed = Math.exp(-DRAG * t);
  const reach = (1 - slowed) / DRAG;
  return {
    x: m.x + m.vx * reach,
    y: m.y + m.vy * reach + (FALL * t * t) / 2,
    size: m.size * Math.min(1, p * 9) * (1 - p ** 3),
    angle: Math.atan2(m.vy * slowed + FALL * t, m.vx * slowed),
    alpha: 1,
  };
}

const between = (from: number, to: number) => from + Math.random() * (to - from);

/** Drops of ink thrown left and right from a key `width` wide */
export function drops(x: number, y: number, width: number, now: number): Mote[] {
  const scale = scaleFor(width);
  return Array.from({ length: 8 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return {
      kind: "drop",
      x: x + side * width * 0.5,
      y: y - 3,
      vx: side * (55 + 46 * (i >> 1) + between(0, 50)) * scale,
      vy: -between(120, 350) * scale,
      size: between(2.6, 5) * scale,
      life: between(560, 840),
      born: now,
    };
  });
}

/** Two small clouds on each side of a key, as a note lands */
export function puffs(x: number, y: number, width: number, now: number): Mote[] {
  const scale = scaleFor(width);
  return [-1, 1].flatMap((side) =>
    [
      [0.75, 5.5],
      [1.2, 4],
    ].map(([away, size]) => ({
      kind: "puff" as const,
      x: x + side * width * away,
      y: y - 5 * scale,
      vx: side * 18 * scale,
      vy: -6 * scale,
      size: size * scale,
      life: 400,
      born: now,
    }))
  );
}

/** One ripple around a key, fainter when there are `others` around it already */
export function ripple(x: number, y: number, width: number, now: number, others: number): Mote {
  return {
    kind: "ring",
    x,
    y,
    vx: 0,
    vy: 0,
    size: width * 1.9,
    life: 620,
    born: now,
    strength: 0.9 / (1 + others / 6),
  };
}

// ── What is drawn ─────────────────────────────────────────────────────────────
const INK = "#23202b";
/** Tinted with the rest, it becomes a deeper shade of the note's colour */
const SOFT_INK = "#85828f";
/** Half the size of what is drawn in each picture */
const BODY = { drop: 15, puff: 21, ring: 88 };
const MAX_HITS = 60;
const MAX_MOTES = 240;
const COLORS = {
  puff: { light: 0xffffff, dark: 0xc6caea },
};

interface Hit {
  id: string;
  midi: number;
  born: number;
  released: number | null;
  halo: Sprite | null;
  glow: Sprite | null;
  strokes: Sprite[];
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
  private readonly pictures = {
    halo: picture(128, 128, drawHalo),
    stroke: picture(96, 28, drawStroke),
    drop: picture(64, 44, drawDrop),
    puff: picture(48, 48, drawPuff),
    ring: picture(192, 192, drawRing),
  };
  private readonly calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  private hits: Hit[] = [];
  private motes: { mote: Mote; sprite: Sprite }[] = [];
  private readonly spare: Sprite[] = [];

  constructor(private readonly place: KeyPlace) {}

  get active() {
    return this.hits.length > 0 || this.motes.length > 0;
  }

  private tint(kind: keyof typeof COLORS) {
    return COLORS[kind][this.darkMode ? "dark" : "light"];
  }

  /** A note reaches its key */
  strike(id: string, midi: number, color: number, style: ImpactStyle, now: number) {
    if (style === "bloom" || style === "glow") {
      if (this.hits.length >= MAX_HITS) this.dropHit(this.hits.shift()!);
      this.hits.push({
        id,
        midi,
        born: now,
        released: null,
        glow: style === "glow" ? this.sprite(this.pictures.halo, color) : null,
        halo: style === "bloom" ? this.sprite(this.pictures.halo, color) : null,
        strokes:
          style === "bloom"
            ? Array.from({ length: STROKES }, () => this.sprite(this.pictures.stroke, color, 0))
            : [],
      });
      return;
    }
    if (this.calm.matches || (style !== "side" && style !== "trail" && style !== "ripple")) return;
    const { x, width } = this.place(midi);
    const thrown =
      style === "ripple"
        ? [ripple(x, this.lineY, width, now, this.motes.length)]
        : (style === "side" ? drops : puffs)(x, this.lineY, width, now);
    const tint = style === "trail" ? this.tint("puff") : color;
    for (const mote of thrown) {
      if (this.motes.length >= MAX_MOTES) this.recycle(this.motes.shift()!.sprite);
      this.motes.push({ mote, sprite: this.sprite(this.pictures[mote.kind], tint) });
    }
  }

  /** The note ends */
  release(id: string, now: number) {
    for (const h of this.hits) if (h.id === id) h.released ??= Math.max(now, h.born + SHORTEST);
  }

  releaseAll(now: number) {
    for (const h of this.hits) h.released ??= Math.max(now, h.born + SHORTEST);
  }

  /** As if the note hadn't reached its key yet */
  takeBack(id: string) {
    this.hits = this.hits.filter((h) => {
      if (h.id === id) this.dropHit(h);
      return h.id !== id;
    });
  }

  /** Move everything to where it is now */
  frame(now: number) {
    this.hits = this.hits.filter((h) => {
      const since = h.released === null || now < h.released ? null : now - h.released;
      if (since !== null && since >= (h.glow ? GLOW_OUT : SHUT)) {
        this.dropHit(h);
        return false;
      }
      this.pose(h, now - h.born, since);
      return true;
    });
    this.motes = this.motes.filter(({ mote, sprite }) => {
      const age = now - mote.born;
      if (age >= mote.life) {
        this.recycle(sprite);
        return false;
      }
      const { x, y, size, angle, alpha } = moteAt(mote, age);
      sprite.visible = size > 0.3;
      sprite.position.set(x, y);
      sprite.rotation = angle;
      sprite.alpha = alpha;
      sprite.scale.set(size / BODY[mote.kind]);
      return true;
    });
  }

  private pose({ midi, born, halo, glow, strokes }: Hit, age: number, since: number | null) {
    const { x, width } = this.place(midi);
    const scale = scaleFor(width);
    const calm = this.calm.matches;
    if (glow) {
      // Low and wide, resting on the key: the notes on their way stay clear
      const level = glowLevel(age, since);
      glow.visible = level > 0.01;
      glow.position.set(x, this.lineY);
      glow.width = width * 4.4;
      glow.height = width * 3;
      glow.alpha = 0.7 * level;
    }
    const redrawn = calm ? 0 : Math.floor(age / REDRAWN) % 3;
    const open = calm ? 0.62 : strokeLength(age, since);
    if (halo) {
      halo.visible = open > 0.01;
      halo.position.set(x, this.lineY);
      halo.width = halo.height = width * (2.2 + 1.8 * open);
      halo.alpha = 0.45 * Math.min(1, open * 1.4);
    }
    const inner = Math.max(width * 0.5 + 8, 21 * scale);
    strokes.forEach((stroke, i) => {
      const angle = -Math.PI + (Math.PI * (i + 0.5)) / STROKES;
      const start = inner + 3 * scale * chance(i + redrawn * 9, 0);
      const long = (15 + 4 * chance(i, born % 97) + 2 * chance(i + redrawn * 5, 2)) * scale * open;
      stroke.visible = long > 1;
      stroke.alpha = 0.75;
      stroke.position.set(x + Math.cos(angle) * start, this.lineY + Math.sin(angle) * start);
      stroke.rotation = angle;
      stroke.width = long;
      stroke.height = 3.5 * scale;
    });
  }

  private sprite(texture: Texture, tint: number, anchorX = 0.5, anchorY = 0.5): Sprite {
    const s = this.spare.pop() ?? new Sprite();
    s.texture = texture;
    s.anchor.set(anchorX, anchorY);
    s.tint = tint;
    s.rotation = 0;
    s.alpha = 1;
    s.scale.set(1);
    s.visible = false; // until frame() puts it in its place
    const over = texture === this.pictures.drop || texture === this.pictures.puff;
    (over ? this.front : this.behind).addChild(s);
    return s;
  }

  private recycle(s: Sprite) {
    s.removeFromParent();
    this.spare.push(s);
  }

  private dropHit({ halo, glow, strokes }: Hit) {
    if (glow) this.recycle(glow);
    if (halo) this.recycle(halo);
    for (const s of strokes) this.recycle(s);
  }

  clear() {
    for (const h of this.hits) this.dropHit(h);
    for (const { sprite } of this.motes) this.recycle(sprite);
    this.hits = [];
    this.motes = [];
  }

  destroy() {
    this.clear();
    for (const s of this.spare) s.destroy();
    for (const p of Object.values(this.pictures)) p.destroy(true);
  }
}

// ── The pictures ──────────────────────────────────────────────────────────────
/** White, tinted when it's shown: a pen line stays near black */
function picture(
  width: number,
  height: number,
  draw: (g: CanvasRenderingContext2D, width: number, height: number) => void
): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.strokeStyle = INK;
  g.lineJoin = "round";
  draw(g, width, height);
  return Texture.from(canvas);
}

/** A short round stroke, like one of a felt pen */
function drawStroke(g: CanvasRenderingContext2D, w: number, h: number) {
  g.lineCap = "round";
  g.lineWidth = h;
  g.strokeStyle = "#ffffff";
  g.beginPath();
  g.moveTo(h / 2, h / 2);
  g.lineTo(w - h / 2, h / 2);
  g.stroke();
}

function drawHalo(g: CanvasRenderingContext2D, w: number) {
  const light = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  light.addColorStop(0, "rgba(255,255,255,1)");
  light.addColorStop(0.45, "rgba(255,255,255,0.55)");
  light.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = light;
  g.fillRect(0, 0, w, w);
}

/** Flying to the right, its tail behind it */
function drawDrop(g: CanvasRenderingContext2D, w: number, h: number) {
  const r = 15;
  const x = w - r - 5;
  const y = h / 2;
  g.beginPath();
  g.moveTo(5, y);
  g.quadraticCurveTo(x - r, y - r, x, y - r);
  g.arc(x, y, r, -Math.PI / 2, Math.PI / 2);
  g.quadraticCurveTo(x - r, y + r, 5, y);
  g.closePath();
  g.fill();
  g.strokeStyle = SOFT_INK;
  g.lineWidth = 4;
  g.stroke();
}

function drawPuff(g: CanvasRenderingContext2D, w: number) {
  g.beginPath();
  g.arc(w / 2, w / 2, w / 2 - 4, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 5;
  g.stroke();
}

/** One turn of the pen: the line is a little uneven, and now thicker, now thinner */
function drawRing(g: CanvasRenderingContext2D, w: number) {
  const points = 72;
  const edge = (out: number) => {
    for (let k = 0; k <= points; k++) {
      const i = out > 0 ? k : points - k;
      const a = (i / points) * Math.PI * 2;
      const line = 5.4 + 1.9 * Math.sin(2 * a + 1) + 0.8 * Math.sin(5 * a);
      const r = 88 + 1.4 * Math.sin(3 * a) + (out * line) / 2;
      const [x, y] = [w / 2 + r * Math.cos(a), w / 2 + r * Math.sin(a)];
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
  };
  g.beginPath();
  edge(1);
  edge(-1);
  g.fill();
}
