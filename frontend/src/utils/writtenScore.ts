/**
 * Notes as the text of a piano score: each on a beat or a part of one, with a
 * length that can be written, in one or two voices a hand. For recordings
 * (heardScore.ts), whose beats are followed by ear, and MIDI files
 * (midiScore.ts), which come with theirs.
 */
import { divide, onsetsOf, type HeardNote } from "./heardRhythm";

/** Ticks of a quarter note: 32nds and triplets of 16ths are whole numbers */
export const QUARTER = 480;
/** A note let go before this much of the way to the next one has a rest after it */
const LET_GO = 0.45;
/** More of a hand's notes than this held over the next ones is the pedal, not the fingers */
const MOST_HELD = 0.45;

export type Hand = "right" | "left";

export interface Placed {
  midi: number;
  tick: number;
  /** When it's let go, in ticks of the player's beat */
  end: number;
  hand: Hand;
  heard: HeardNote;
}

/** Notes of one hand struck together, as written */
interface Written {
  tick: number;
  end: number;
  pitches: number[];
}

export interface Beat {
  /** When it falls, in the notes' own time, and the next one */
  from: number;
  to: number;
  tick: number;
  length: number;
  /** Falls into three: the beats of 6/8 */
  compound: boolean;
}

export interface Bar {
  from: number;
  to: number;
  /** Ticks of a beat */
  beat: number;
  compound: boolean;
  /** As written: "3/4" */
  metre: string;
}

export interface Grid {
  bars: Bar[];
  /** Beats cut into three (by hand), where the music isn't in threes already: their ticks */
  triplets: Record<Hand, Set<number>>;
  /**
   * The lengths are the composer's, not a player's: what's held is meant to be.
   * How much of its length a note usually sounds.
   */
  gate?: number;
}

/** The bar a tick is in; the last one goes on */
function barAt(bars: Bar[], tick: number): number {
  let low = 0;
  let high = bars.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (bars[mid]!.from <= tick) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** The start of the beat a tick is in */
const beatAt = (bar: Bar, tick: number) =>
  bar.from + Math.floor((tick - bar.from) / bar.beat) * bar.beat;

// ── On the beats ──────────────────────────────────────────────────────────────

/** Each onset on a beat or a part of one. The hands may cut a beat differently */
export function placeNotes(
  /** In the order they start */
  sorted: HeardNote[],
  handOf: Map<HeardNote, Hand>,
  beats: Beat[]
): { notes: Placed[]; triplets: Grid["triplets"] } {
  /** Where a time falls, in ticks */
  let b = 0;
  const tickOf = (t: number) => {
    while (b > 0 && beats[b]!.from > t) b--;
    while (b < beats.length - 1 && beats[b]!.to <= t) b++;
    const { from, to, tick, length } = beats[b]!;
    return Math.max(0, tick + ((t - from) / (to - from)) * length);
  };

  const triplets: Grid["triplets"] = { right: new Set(), left: new Set() };
  const placed: Placed[] = [];
  const onsets = onsetsOf(sorted);
  let next = 0;
  beats.forEach(({ from, to, tick: beatTick, length: beat, compound }, i) => {
    const mine: typeof onsets = [];
    while (next < onsets.length && (onsets[next]!.t < to - 0.022 || i === beats.length - 1))
      mine.push(onsets[next++]!);
    if (!mine.length) return;
    const both = divide(
      mine.map((o) => o.t),
      from,
      to,
      compound
    );
    const byHand = (["right", "left"] as const).map((hand) => {
      const times = mine.filter((o) => o.notes.some((n) => handOf.get(n) === hand));
      return {
        hand,
        ...divide(
          times.map((o) => o.t),
          from,
          to,
          compound
        ),
      };
    });
    // Two against three: each hand simple, the two together not
    const apart = byHand[0]!.cost + byHand[1]!.cost + 1 < both.cost;
    for (const { hand, parts: own } of byHand) {
      const parts = apart ? own : both.parts;
      if (!compound && parts % 3 === 0) triplets[hand].add(beatTick);
      let before = -1;
      for (const o of mine) {
        const struck = o.notes.filter((n) => handOf.get(n) === hand);
        if (!struck.length) continue;
        let slot = Math.min(parts, Math.max(0, Math.round(((o.t - from) / (to - from)) * parts)));
        // One after the other stays so, if there's room
        if (slot === before && slot < parts - 1) slot++;
        before = slot;
        const tick = beatTick + (slot * beat) / parts;
        for (const n of struck)
          placed.push({
            midi: n.midi,
            tick,
            end: Math.max(tick + 1, tickOf(n.end)),
            hand,
            heard: n,
          });
      }
    }
  });

  // The same key twice at once: the longer one
  const seen = new Map<string, Placed>();
  for (const n of placed) {
    const key = `${n.tick}:${n.midi}`;
    const same = seen.get(key);
    if (!same || n.end > same.end) seen.set(key, n);
  }
  return {
    notes: [...seen.values()].sort((x, y) => x.tick - y.tick || x.midi - y.midi),
    triplets,
  };
}

// ── Written lengths ───────────────────────────────────────────────────────────

/** The end of a note let go at `end`: the next simple place in its beat, or a beat */
function tidyEnd(n: { tick: number; end: number }, grid: Grid, hand: Hand): number {
  const bar = grid.bars[barAt(grid.bars, n.tick)]!;
  const { beat } = bar;
  const from = beatAt(bar, n.tick);
  const inThree = bar.compound || grid.triplets[hand].has(from);
  if (n.end <= from + beat * 1.1) {
    for (const part of inThree ? [beat / 3, beat / 6] : [beat / 2, beat / 4]) {
      if ((n.tick - from) % part) continue;
      const end = n.tick + Math.max(1, Math.ceil((n.end - n.tick) / part - 0.3)) * part;
      return Math.min(end, from + beat);
    }
    return from + beat;
  }
  return bar.from + Math.round((n.end - bar.from) / beat) * beat;
}

/** The end of a note written `length` long: the nearest place its own beat has */
function exactEnd(n: { tick: number; end: number }, grid: Grid, hand: Hand): number {
  const { beat } = grid.bars[barAt(grid.bars, n.tick)]!;
  const length = (n.end - n.tick) / grid.gate!;
  const simple = [beat, beat / 2, beat / 4, beat / 3].find((part) => {
    const parts = Math.round(length / part);
    return parts > 0 && Math.abs(parts * part - length) <= Math.max(0.12 * length, 0.06 * beat);
  });
  const end = n.tick + (simple ? Math.round(length / simple) * simple : length);
  const bar = grid.bars[barAt(grid.bars, end)]!;
  const from = beatAt(bar, end);
  const inThree = bar.compound || grid.triplets[hand].has(from);
  const part = bar.beat / (inThree ? 6 : 4);
  const snapped = from + Math.round((end - from) / part) * part;
  return snapped > n.tick ? snapped : from + Math.ceil((n.tick + 1 - from) / part) * part;
}

/** A hand's second voice is over the first one, or under it */
type Side = "over" | "under";

interface Voices {
  main: Written[];
  second: Written[];
  /** Where the second voice is, in the bars that have one */
  sides: Map<number, Side>;
}

/** The notes held past the hand's next one, that make a voice of their own */
function secondVoice(notes: Placed[], grid: Grid, hand: Hand, after: Map<number, number>) {
  const { bars, gate } = grid;
  const barOf = (t: number) => barAt(bars, t);
  /** When the first note of each chord is let go */
  const shortest = new Map<number, number>();
  for (const n of notes) shortest.set(n.tick, Math.min(n.end, shortest.get(n.tick) ?? n.end));
  const held = new Set(
    notes.filter((n) => {
      const bar = bars[barOf(n.tick)]!;
      const next = after.get(n.tick)!;
      if (gate && n.end > (shortest.get(n.tick) ?? n.end) + bar.beat * 0.4) return true;
      if (next >= bars[bars.length - 1]!.to) return false;
      return gate
        ? n.end >= next + bar.beat * 0.2
        : beatAt(bar, n.tick) === n.tick && n.end >= next + bar.beat * 0.6;
    })
  );
  const perBar = new Map<number, { all: number; held: number }>();
  for (const n of notes) {
    const count = perBar.get(barOf(n.tick)) ?? { all: 0, held: 0 };
    perBar.set(barOf(n.tick), count);
    count.all++;
    if (held.has(n)) count.held++;
  }

  const second = new Map<Placed, Side>();
  for (const [i, n] of notes.entries()) {
    if (!held.has(n)) continue;
    const count = perBar.get(barOf(n.tick))!;
    if (!gate && count.held > count.all * MOST_HELD) continue;
    const meanwhile: Placed[] = [];
    let first = i;
    while (first > 0 && notes[first - 1]!.tick === n.tick) first--;
    for (let j = first; j < notes.length && notes[j]!.tick < n.end - 1; j++)
      if (notes[j] !== n && !(gate && notes[j]!.tick === n.tick && held.has(notes[j]!)))
        meanwhile.push(notes[j]!);
    const over = meanwhile.every((m) => m.midi < n.midi);
    const under = meanwhile.every((m) => m.midi > n.midi);
    // The hand's outer voice: the bass on the left, the tune on the right. What
    // the composer wrote as held is also a chord under a tune, or over a bass.
    if (over && (gate || hand === "right")) second.set(n, "over");
    else if (under && (gate || hand === "left")) second.set(n, "under");
  }

  // One side in each bar: that of the notes held into it, or else of most
  const sides = new Map<number, Side>();
  const starting = new Map<number, Placed[]>();
  for (const n of second.keys())
    starting.set(barOf(n.tick), [...(starting.get(barOf(n.tick)) ?? []), n]);
  for (const [bar, mine] of starting) {
    const overs = mine.filter((n) => second.get(n) === "over").length;
    const side = sides.get(bar) ?? (overs * 2 >= mine.length ? "over" : "under");
    for (const n of mine) {
      if (second.get(n) !== side) {
        second.delete(n);
        continue;
      }
      for (let b = bar; b < bars.length && bars[b]!.from < n.end; b++)
        if (!sides.has(b)) sides.set(b, side);
    }
  }
  return { second: new Set(second.keys()), sides };
}

/** A hand's notes in one line, and a second for the ones held under or over it */
function voicesOf(notes: Placed[], grid: Grid, hand: Hand): Voices {
  const { bars, gate } = grid;
  const close = bars[bars.length - 1]!.to;
  const ticks = [...new Set(notes.map((n) => n.tick))].sort((a, b) => a - b);
  const after = new Map(ticks.map((t, i) => [t, ticks[i + 1] ?? close]));
  const { second, sides } = secondVoice(notes, grid, hand, after);

  const line = (mine: Placed[], isSecond: boolean): Written[] => {
    const groups = new Map<number, Placed[]>();
    for (const n of mine) groups.set(n.tick, [...(groups.get(n.tick) ?? []), n]);
    const starts = [...groups.keys()].sort((a, b) => a - b);
    return starts.map((tick, i) => {
      const group = groups.get(tick)!;
      const next = starts[i + 1] ?? close;
      const letGo = Math.max(...group.map((n) => n.end));
      const gap = next - tick;
      const bar = bars[barAt(bars, tick)]!;
      let end: number;
      if (gate) {
        const joined = !isSecond && letGo - tick >= gap * (gate - 0.1) && gap <= bar.to - bar.from;
        end = joined ? next : Math.min(next, exactEnd({ tick, end: letGo }, grid, hand));
      } else {
        const joined =
          !isSecond &&
          (letGo - tick >= gap * LET_GO && gap <= bar.to - bar.from ? true : gap <= bar.beat / 2);
        end = joined
          ? next
          : Math.min(next, Math.max(tidyEnd({ tick, end: letGo }, grid, hand), tick + 1));
      }
      return { tick, end, pitches: [...new Set(group.map((n) => n.midi))] };
    });
  };
  return {
    main: line(
      notes.filter((n) => !second.has(n)),
      false
    ),
    second: line([...second], true),
    sides,
  };
}

// ── The score, as ABC text ────────────────────────────────────────────────────

/** 32nd notes are the unit */
const UNIT = QUARTER / 8;
const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** A pitch by its name in the key: C sharp in D minor, B flat in F major */
function spell(midi: number, fifths: number): string {
  // The key's own seven, the three sharps after them and the two flats before
  let place = fifths - 2;
  while ((((place * 7) % 12) + 12) % 12 !== midi % 12) place++;
  if (place === fifths + 9) place -= 12;
  if (place > 12) place -= 12;
  if (place < -8) place += 12;
  const step = "FCGDAEB"[(((place + 1) % 7) + 7) % 7]!;
  const alter = Math.floor((place + 1) / 7);
  const octave = (midi - alter - SEMITONES[step]!) / 12 - 1;
  const sign = alter > 0 ? "^".repeat(alter) : alter < 0 ? "_".repeat(-alter) : "=";
  return (
    sign +
    (octave >= 5 ? step.toLowerCase() + "'".repeat(octave - 5) : step + ",".repeat(4 - octave))
  );
}

/** One voice of one bar */
function barText(
  voice: Written[],
  { from, to, beat, compound }: Bar,
  triplets: Set<number>,
  fifths: number
): string {
  interface Piece {
    tick: number;
    end: number;
    pitches: number[];
    tied: boolean;
  }
  const pieces: Piece[] = [];
  /** Within its beat */
  const into = (t: number) => (t - from) % beat;
  const beatOf = (t: number) => t - into(t);
  const inThree = (t: number) => triplets.has(beatOf(t));
  const add = (start: number, end: number, pitches: number[], tiedOn: boolean) => {
    let tick = start;
    while (tick < end) {
      let stop = end;
      const nextBeat = beatOf(tick) + beat;
      if (stop > nextBeat) {
        // Whole beats go together, unless a triplet or a note off the beat is in the way
        const whole = into(tick) === 0 && !inThree(tick) ? beatOf(end) : nextBeat;
        stop = Math.max(nextBeat, whole);
        for (let t = tick; t < stop; t += beat)
          if (inThree(t)) {
            stop = Math.max(t, nextBeat);
            break;
          }
        const dotted =
          into(tick) === 0 && end - tick === beat * 1.5 && !inThree(tick) && !inThree(nextBeat);
        const across =
          !compound &&
          into(tick) * 2 === beat &&
          end - tick === beat &&
          !inThree(tick) &&
          !inThree(nextBeat);
        if (dotted || across) stop = end;
        // Five beats, or three from the second of four, aren't one note
        const count = (stop - tick) / beat;
        if (!compound && Number.isInteger(count) && count > 4) stop = tick + 4 * beat;
        if (compound && count === 3) stop = tick + 2 * beat;
      }
      pieces.push({ tick, end: stop, pitches, tied: pitches.length > 0 && (stop < end || tiedOn) });
      tick = stop;
    }
  };
  let at = from;
  for (const n of voice) {
    if (n.tick >= to) break;
    if (n.end <= from) continue;
    const start = Math.max(from, n.tick);
    if (start > at) add(at, start, [], false);
    add(start, Math.min(to, n.end), n.pitches, n.end > to);
    at = Math.min(to, n.end);
  }
  if (at < to) add(at, to, [], false);

  let text = "";
  let left = 0;
  pieces.forEach((p, i) => {
    if (into(p.tick) === 0) text += " ";
    const three = inThree(p.tick);
    if (three && left === 0) {
      const end = beatOf(p.tick) + beat;
      while (pieces[i + left] && pieces[i + left]!.tick < end) left++;
      if (left === 1 && p.end - p.tick === beat) left = 0;
      else text += `(3:2:${left}`;
    }
    const units = ((p.end - p.tick) / UNIT) * (left ? 1.5 : 1);
    if (left) left--;
    const names = p.pitches.map((m) => spell(m, fifths)).join("");
    const length = Number.isInteger(units) ? `${units}` : `${Math.round(units * 2)}/2`;
    text += (!p.pitches.length ? "z" : p.pitches.length > 1 ? `[${names}]` : names) + length;
    if (p.tied) text += "-";
  });
  return text.trim();
}

export function toAbc({
  title,
  composer,
  notes,
  grid,
  fifths,
  minor,
  bpm,
}: {
  title: string;
  composer?: string | null;
  notes: Placed[];
  grid: Grid;
  fifths: number;
  minor: boolean;
  /** Of the first bar's beat */
  bpm: number;
}): string {
  const { bars } = grid;
  const names = ["Cb", "Gb", "Db", "Ab", "Eb", "Bb", "F", "C", "G", "D", "A", "E", "B", "F#", "C#"];
  const key = names[fifths + 7 + (minor ? 3 : 0)] ?? ["G#", "D#", "A#"][fifths - 5];
  // Beats are quarters, eighths and so on, or dotted ones
  const { beat, compound } = bars[0]!;
  const lines = [
    "X:1",
    `T:${title.replace(/[%\\\n]/g, " ")}`,
    ...(composer ? [`C:${composer.replace(/[%\\\n]/g, " ")}`] : []),
    `M:${bars[0]!.metre}`,
    "L:1/32",
    `Q:${compound ? 3 : 1}/${((compound ? 3 : 1) * 4 * QUARTER) / beat}=${bpm}`,
    "%%score {1 2}",
    `K:${key}${minor ? "m" : ""}`,
  ];
  (["right", "left"] as const).forEach((hand, i) => {
    const mine = notes.filter((n) => n.hand === hand);
    const { main, second, sides } = voicesOf(mine, grid, hand);
    /** The upper voice first */
    const placeOf = (voice: Written[], bar: number) =>
      sides.get(bar) === (voice === main ? "over" : "under") ? 1 : 0;
    // Where the voices change places a tie can't go on: the note ends there
    for (const voice of [main, second])
      for (const n of voice)
        for (let b = barAt(bars, n.tick); bars[b + 1] && n.end > bars[b]!.to; b++)
          if (placeOf(voice, b) !== placeOf(voice, b + 1)) n.end = bars[b]!.to;
    let fromMain = 0;
    let fromSecond = 0;
    const text = bars.map((bar, b) => {
      while ((main[fromMain]?.end ?? Infinity) <= bar.from) fromMain++;
      while ((second[fromSecond]?.end ?? Infinity) <= bar.from) fromSecond++;
      const lower = barText(main.slice(fromMain), bar, grid.triplets[hand], fifths);
      const metre = b && bar.metre !== bars[b - 1]!.metre ? `[M:${bar.metre}] ` : "";
      if (!sides.has(b)) return metre + lower;
      const other = barText(second.slice(fromSecond), bar, grid.triplets[hand], fifths);
      return metre + (sides.get(b) === "over" ? [other, lower] : [lower, other]).join(" & ");
    });
    lines.push(`V:${i + 1} clef=${i ? "bass" : "treble"}`, text.join(" |\n") + " |]");
  });
  return lines.join("\n");
}
