/** What helps to read the falling notes: bar numbers, beat lines and pedal marks. */
import { Container, Graphics, Text, type TextStyleOptions } from "pixi.js";
import type { SustainRange } from "@bach-to-basics/shared";
import { UI_FONT, UI_FONT_SCALE } from "../../utils/uiFont";

/** The stage at one moment of the song */
export interface Moment {
  seconds: number;
  /** Where the notes meet the keys */
  hitY: number;
  pxPerSec: number;
  width: number;
  height: number;
  viewportSeconds: number;
}

const yOf = (seconds: number, m: Moment) => m.hitY - (seconds - m.seconds) * m.pxPerSec;

/** Texts made once and used again, since making one is slow */
class TextPool {
  readonly layer = new Container();
  private readonly texts: Text[];
  private used = 0;

  constructor(size: number, style: TextStyleOptions) {
    this.texts = Array.from({ length: size }, () => {
      const t = new Text({
        text: "",
        style: { fontSize: 11 * UI_FONT_SCALE, fontFamily: UI_FONT, ...style },
      });
      t.x = 10; // the header's gutter
      t.visible = false;
      return t;
    });
    this.layer.addChild(...this.texts);
  }

  start() {
    this.used = 0;
  }

  /** False when there's none left */
  put(text: string, y: number): boolean {
    const t = this.texts[this.used];
    if (!t) return false;
    this.used++;
    t.text = text;
    t.y = y;
    t.visible = true;
    return true;
  }

  /** Hide those not used since start() */
  finish() {
    for (let i = this.used; i < this.texts.length; i++) this.texts[i]!.visible = false;
  }
}

export class MeasureNumbers {
  private readonly pool = new TextPool(60, { fill: 0x8896b8, fontWeight: "600" });
  readonly layer = this.pool.layer;

  /** `starts`: when each bar starts, in seconds */
  draw(starts: number[], m: Moment) {
    this.pool.start();
    for (let i = 0; i < starts.length; i++) {
      const until = starts[i]! - m.seconds;
      if (until < -0.5 || until > m.viewportSeconds + 0.5) continue;
      const y = yOf(starts[i]!, m);
      if (y < -15 || y > m.height + 15) continue;
      if (!this.pool.put(String(i + 1), y - 10)) break;
    }
    this.pool.finish();
  }
}

export class BeatLines {
  readonly layer = new Graphics();

  clear() {
    this.layer.clear();
  }

  draw(beats: number[], measureStarts: number[], dark: boolean, m: Moment) {
    this.layer.clear();
    if (!beats.length) return;
    // In hundredths, so the same moment is found again
    const measures = new Set(measureStarts.map((s) => Math.round(s * 100)));
    const color = dark ? 0x8896b8 : 0x4a5568;
    const alpha = dark ? { measure: 0.2, beat: 0.08 } : { measure: 0.35, beat: 0.15 };
    for (const beat of beats) {
      const until = beat - m.seconds;
      if (until < -0.3 || until > m.viewportSeconds + 0.3) continue;
      const y = Math.round(yOf(beat, m));
      if (y < 0 || y > m.height + 1) continue;
      const measure = measures.has(Math.round(beat * 100));
      this.layer.rect(0, y, m.width, measure ? 1.5 : 1);
      this.layer.fill({ color, alpha: measure ? alpha.measure : alpha.beat });
    }
  }
}

const PEDAL_COLOR = 0xa855f7;
/** Height of a pedal mark with the gap around it */
const MARK_HEIGHT = 16;

/**
 * "Ped" where the pedal goes down (it reaches the keys first) and "✱" where it
 * comes up, joined by a thin line on the left, as in printed music.
 */
export class PedalMarks {
  readonly line = new Graphics();
  private readonly pool = new TextPool(80, {
    fill: PEDAL_COLOR,
    fontStyle: "italic",
    fontWeight: "700",
  });
  readonly texts = this.pool.layer;

  clear() {
    this.line.clear();
    this.pool.start();
    this.pool.finish();
  }

  draw(ranges: SustainRange[], m: Moment) {
    this.line.clear();
    this.pool.start();
    /** Where the last "✱" is: a "Ped" keeps clear of it */
    let released = -999;
    for (const { startSeconds, endSeconds } of ranges) {
      if (endSeconds - m.seconds < -0.5) continue;
      if (startSeconds - m.seconds > m.viewportSeconds + 0.5) continue;
      const top = Math.max(0, yOf(endSeconds, m));
      const bottom = Math.min(m.height + 14, yOf(startSeconds, m));
      if (bottom <= top) continue;

      this.line.rect(9, top, 1, bottom - top);
      this.line.fill({ color: PEDAL_COLOR, alpha: 0.55 });

      const pressed = Math.min(bottom - 14, m.height - 14);
      if (pressed - released > MARK_HEIGHT && bottom >= -4) this.pool.put("Ped", pressed);
      // Only with room for both
      if (bottom - top < MARK_HEIGHT * 2 || top > m.height) continue;
      const y = Math.max(2, top - 13);
      if (this.pool.put("✱", y)) released = y;
    }
    this.pool.finish();
  }
}
