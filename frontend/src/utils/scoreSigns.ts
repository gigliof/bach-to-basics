/** Changes the time or the key signature, from a bar on or in the whole score. */
import { nominal, type Score, type ScoreBar } from "./scoreXml";
import {
  Refused,
  apply,
  heldBy,
  insertAfter,
  keyAlter,
  remove,
  respell,
  rests,
  tieOf,
  units,
  withDuration,
  withPitch,
  type Edits,
} from "./scoreWrite";

type Sign = "time" | "key";
const signs = (bar: ScoreBar, sign: Sign) =>
  bar.attributes.some((a) => new RegExp(`<${sign}(?=[\\s>])`).test(a.text));

/** The bars of a part a change reaches: up to the next one written, or all of them (null) */
function reach(bars: ScoreBar[], from: number | null, sign: Sign): ScoreBar[] {
  if (from === null) return bars;
  const next = bars.findIndex((b) => b.index > from && signs(b, sign));
  return bars.slice(from, next < 0 ? undefined : next);
}

/** The signature at the first bar, and none after it */
function write(bars: ScoreBar[], sign: Sign, el: string): Edits {
  const edits: Edits = [];
  const [first] = bars;
  if (!first) return edits;
  const head = first.attributes.find((a) => a.offset === 0);
  for (const bar of bars)
    for (const a of bar.attributes) {
      let text = remove(a.text, sign);
      if (a === head) {
        const before = ["footnote", "level", "divisions", ...(sign === "time" ? ["key"] : [])];
        const put = insertAfter(text, before, el);
        text = put === text ? text.replace(/^<attributes[^>]*>/, (o) => o + el) : put;
      } else if (/^<attributes[^>]*>\s*<\/attributes>$/.test(text)) text = "";
      if (text !== a.text) edits.push({ from: a.from, to: a.to, text });
    }
  if (!head)
    edits.push({ from: first.from, to: first.from, text: `<attributes>${el}</attributes>` });
  return edits;
}

/**
 * The bar lines stay: each bar keeps its notes, and gains or loses rests at its
 * end. Refused where a bar has notes past the new end.
 */
export function setTime(score: Score, from: number | null, beats: number, type: number): string {
  const length = nominal({ time: { beats, type } });
  const el = `<time><beats>${beats}</beats><beat-type>${type}</beat-type></time>`;
  const edits: Edits = [];
  for (const part of score.parts) {
    const bars = reach(part, from, "time");
    edits.push(...write(bars, "time", el));
    for (const bar of bars) edits.push(...refit(bar, length, `${beats}/${type}`));
  }
  return apply(score.xml, edits);
}

function refit(bar: ScoreBar, length: number, name: string): Edits {
  const edits: Edits = [];
  const { divisions, items } = bar;
  let at = 0;
  for (let i = 0; i < items.length;) {
    // One voice, up to where the time goes back
    const start = at;
    let next = i;
    let end = at;
    let content = at;
    let kept = i;
    for (; next < items.length && items[next]!.kind !== "backup"; next++) {
      const item = items[next]!;
      end += item.duration;
      if (item.note && (item.note.pitch || item.note.tuplet)) {
        content = end;
        kept = next + 1;
      }
    }
    if (content > length + 0.5)
      throw new Refused(
        `Bar ${bar.index + 1} has notes past ${name}: shorten or delete them first.`
      );
    const full = !bar.partial && Math.abs(end - bar.length) < 0.5;
    const to = end > length + 0.5 || full ? length : end;
    const backup = items[next];
    if (Math.abs(to - end) > 0.5) {
      const tail = items.slice(kept, next);
      const like = items.slice(i, next).find((x) => x.note)?.note;
      const room = to - content;
      let text: string;
      if (!like || (tail.length > 0 && tail.every((x) => x.kind === "forward")))
        text = room > 0.5 ? forward(units(room, divisions)) : "";
      else if (kept === i && start === 0)
        // Nothing but rests: a rest as long as the bar
        text =
          `<note><rest measure="yes"/><duration>${units(to, divisions)}</duration>` +
          `<voice>${like.voice}</voice>${/<staff\b[^>]*>[^<]*<\/staff>/.exec(like.text)?.[0] ?? ""}</note>`;
      else text = rests(room, like, divisions);
      const point = kept > i ? items[kept - 1]!.to : items[i]!.from;
      edits.push({ from: point, to: tail.length ? tail[tail.length - 1]!.to : point, text });
      if (backup) {
        const back = to - (end - backup.duration);
        edits.push({
          from: backup.from,
          to: backup.to,
          text:
            Math.abs(back) < 0.5
              ? ""
              : back > 0
                ? withDuration(backup.text, back, divisions)
                : forward(units(-back, divisions)),
        });
      }
    }
    at = backup ? Math.max(0, end - backup.duration) : end;
    i = next + 1;
  }
  return edits;
}
const forward = (duration: number) => `<forward><duration>${duration}</duration></forward>`;

/**
 * The notes stay where they're written and sound in the new key: it's the key
 * that was misread. Those with an accidental of their own keep their pitch.
 */
export function setKey(score: Score, from: number | null, fifths: number): string {
  const el = `<key><fifths>${fifths}</fifths></key>`;
  const edits: Edits = [];
  const reached = new Set<ScoreBar>();
  for (const part of score.parts) {
    const bars = reach(part, from, "key");
    edits.push(...write(bars, "key", el));
    for (const b of bars) reached.add(b);
  }
  const ids = new Set<number>();
  for (const bar of reached) {
    const own = heldBy(bar);
    for (const { note: n } of bar.items) {
      if (!n?.pitch || n.tieStop || own.has(n)) continue;
      const alter = keyAlter(fifths, n.pitch.step);
      if (alter === n.pitch.alter) continue;
      for (const t of n.grace ? [n] : tieOf(score, n)) {
        if (ids.has(t.id)) continue;
        ids.add(t.id);
        edits.push({ from: t.from, to: t.to, text: withPitch(t.text, { ...n.pitch, alter }) });
      }
    }
  }
  return respell(
    apply(score.xml, edits),
    ids,
    null,
    [...reached].map((b) => ({ part: b.part, bar: b.index }))
  );
}

/** What's in effect at a bar */
export function signsAt(score: Score, from: number | null) {
  const bar = score.parts[0]?.[from ?? 0];
  return { time: bar?.time ?? { beats: 4, type: 4 }, fifths: bar?.fifths[0] ?? 0 };
}
