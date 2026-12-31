/**
 * A stand-in for PixiJS, which needs a real canvas: it keeps what was drawn
 * instead of drawing it. Use it with
 * vi.mock("pixi.js", () => import("./fakePixi")).
 */
import { vi } from "vitest";

const point = (x = 0, y = x) => ({
  x,
  y,
  set(nx: number, ny = nx) {
    this.x = nx;
    this.y = ny;
  },
});

export class Container {
  x = 0;
  y = 0;
  alpha = 1;
  visible = true;
  interactive = false;
  cursor = "";
  scale = point(1);
  children: Container[] = [];
  private readonly listeners = new Map<string, () => void>();

  addChild(...children: Container[]) {
    this.children.push(...children);
  }
  removeChildren() {
    this.children = [];
  }
  on(event: string, listener: () => void) {
    this.listeners.set(event, listener);
  }
  /** Do as if the pointer did this */
  emit(event: string) {
    this.listeners.get(event)?.();
  }
}

/** One thing drawn: what was called, and with what */
export type Drawn = [name: string, ...args: unknown[]];

export class Graphics extends Container {
  drawn: Drawn[] = [];

  private keep(...drawn: Drawn) {
    this.drawn.push(drawn);
    return this;
  }
  clear() {
    this.drawn = [];
    return this;
  }
  rect = (...a: unknown[]) => this.keep("rect", ...a);
  roundRect = (...a: unknown[]) => this.keep("roundRect", ...a);
  circle = (...a: unknown[]) => this.keep("circle", ...a);
  poly = (...a: unknown[]) => this.keep("poly", ...a);
  fill = (...a: unknown[]) => this.keep("fill", ...a);
  stroke = (...a: unknown[]) => this.keep("stroke", ...a);
  /** Every call of one kind, without its name */
  all = (name: string) => this.drawn.filter((d) => d[0] === name).map((d) => d.slice(1));
}

export class Text extends Container {
  text: string;
  style: Record<string, unknown>;
  anchor = point();
  constructor({ text, style }: { text: string; style: Record<string, unknown> }) {
    super();
    this.text = text;
    this.style = style;
  }
}

export class FillGradient {
  destroyed = false;
  readonly options: { colorStops: { offset: number; color: number | string }[] };
  constructor(options: FillGradient["options"]) {
    this.options = options;
  }
  destroy() {
    this.destroyed = true;
  }
}

export class Ticker {
  static system = new Ticker();
  started = true;
  readonly listeners = new Set<() => void>();
  add(fn: () => void) {
    this.listeners.add(fn);
  }
  remove(fn: () => void) {
    this.listeners.delete(fn);
  }
  start() {
    this.started = true;
  }
  stop() {
    this.started = false;
  }
}

export const EventsTicker = { removeTickerListener() {} };
export const UPDATE_PRIORITY = { UTILITY: -50 };

export class Application {
  stage = new Container();
  ticker = new Ticker();
  renderer = { resize: vi.fn() };
  destroy = vi.fn();
  init = () => Promise.resolve();
}
