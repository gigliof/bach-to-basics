/**
 * A recording as sheet music. All a recording gives is when each key went down
 * and up; here the notes get their beats and bars (heardRhythm.ts), their hands
 * and their written lengths, and become a score like any other.
 *
 * The sheet has the tidy rhythm; the notes keep the player's own timing, and
 * the tempo map follows the player beat by beat, so the two stay together.
 */
import type { MusicDocument, NoteEvent, TempoEvent } from "@bach-to-basics/shared";
import { assignHands } from "../hands/assign";
import { abcToMusicXml } from "./abc";
import { buildEasierMidi } from "./easier";
import {
  divide,
  hearRhythm,
  keyOf,
  onsetsOf,
  type HeardNote,
  type HeardRhythm,
} from "./heardRhythm";
import { playScore } from "./scoreDocument";

/** Ticks of a quarter note: 32nds and triplets of 16ths are whole numbers */
const QUARTER = 480;
/** A note let go before this much of the way to the next one has a rest after it */
const LET_GO = 0.45;
/** More of a hand's notes than this held over the next ones is the pedal, not the fingers */
const MOST_HELD = 0.45;

type Hand = "right" | "left";

interface Placed {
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

interface Grid {
  beat: number;
  bar: number;
  /** Ticks before the first bar line */
  pickup: number;
  /** Beats cut into three (by hand), where the music isn't in threes already */
  triplets: Record<Hand, Set<number>>;
  compound: boolean;
}

/** An octave, a twelfth and two octaves up: the loudest overtones of a key */
const OVERTONES = [12, 19, 24];

/**
 * Without the notes nobody played. A key's overtones are often taken for soft
 * notes that start with it. And a key still sounding seems to be struck again
 * when one of its overtones is played as a note: it only goes on.
 */
export function withoutGhosts(notes: HeardNote[]): HeardNote[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start).map((n) => ({ ...n }));
  const near = (i: number, before: number, after: number) => {
    const out: HeardNote[] = [];
    for (let j = i - 1; j >= 0 && sorted[i].start - sorted[j].start < before; j--)
      out.push(sorted[j]);
    for (let j = i + 1; j < sorted.length && sorted[j].start - sorted[i].start < after; j++)
      out.push(sorted[j]);
    return out;
  };
  const kept: HeardNote[] = [];
  const lastOf = new Map<number, HeardNote>();
  sorted.forEach((n, i) => {
    const under = (m: HeardNote) => OVERTONES.includes(n.midi - m.midi);
    if (near(i, 0.12, 0.03).some((m) => under(m) && n.velocity < m.velocity * 0.6)) return;
    const last = lastOf.get(n.midi);
    if (last && n.start - last.end < 0.06) {
      // Struck with the same higher key the time before too: an octave that's played
      const again = (m: HeardNote) =>
        sorted.some((o) => o.midi === m.midi && Math.abs(o.start - last.start) < 0.05);
      const stirred = near(i, 0.035, 0.035).some(
        (m) => OVERTONES.includes(m.midi - n.midi) && n.velocity < m.velocity && !again(m)
      );
      if (stirred) {
        last.end = Math.max(last.end, n.end);
        return;
      }
    }
    lastOf.set(n.midi, n);
    kept.push(n);
  });
  return kept;
}

// ── From seconds to beats ─────────────────────────────────────────────────────

/** Each onset on a beat or a part of one. The hands may cut a beat differently */
function place(notes: HeardNote[], rhythm: HeardRhythm): { notes: Placed[]; grid: Grid } {
  const { beats, compound, perBar, pickup } = rhythm;
  const beat = compound ? QUARTER * 1.5 : QUARTER;
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.midi - b.midi);
  const sides = assignHands(sorted.map((n) => ({ ...n, hand: "unknown", finger: null })));
  const handOf = new Map(sorted.map((n, i) => [n, sides[i] as Hand]));

  /** Where a time falls, in ticks */
  let b = 0;
  const tickOf = (t: number) => {
    while (b > 0 && beats[b] > t) b--;
    while (b < beats.length - 2 && beats[b + 1] <= t) b++;
    return Math.max(0, (b + (t - beats[b]) / (beats[b + 1] - beats[b])) * beat);
  };

  const triplets: Grid["triplets"] = { right: new Set(), left: new Set() };
  const placed: Placed[] = [];
  const onsets = onsetsOf(sorted);
  let next = 0;
  for (let i = 0; i < beats.length - 1; i++) {
    const [from, to] = [beats[i], beats[i + 1]];
    const mine: typeof onsets = [];
    while (next < onsets.length && (onsets[next].t < to - 0.022 || i === beats.length - 2))
      mine.push(onsets[next++]);
    if (!mine.length) continue;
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
    const apart = byHand[0].cost + byHand[1].cost + 1 < both.cost;
    for (const { hand, parts: own } of byHand) {
      const parts = apart ? own : both.parts;
      if (!compound && parts % 3 === 0) triplets[hand].add(i);
      let before = -1;
      for (const o of mine) {
        const struck = o.notes.filter((n) => handOf.get(n) === hand);
        if (!struck.length) continue;
        let slot = Math.min(parts, Math.max(0, Math.round(((o.t - from) / (to - from)) * parts)));
        // One after the other stays so, if there's room
        if (slot === before && slot < parts - 1) slot++;
        before = slot;
        const tick = i * beat + (slot * beat) / parts;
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
  }

  // The same key twice at once: the longer one
  const seen = new Map<string, Placed>();
  for (const n of placed) {
    const key = `${n.tick}:${n.midi}`;
    const same = seen.get(key);
    if (!same || n.end > same.end) seen.set(key, n);
  }
  return {
    notes: [...seen.values()].sort((x, y) => x.tick - y.tick || x.midi - y.midi),
    grid: { beat, bar: beat * perBar, pickup: beat * pickup, triplets, compound },
  };
}

// ── Written lengths ───────────────────────────────────────────────────────────

/** The end of a note let go at `end`: the next simple place in its beat, or a beat */
function tidyEnd(n: { tick: number; end: number }, grid: Grid, hand: Hand): number {
  const { beat } = grid;
  const from = Math.floor(n.tick / beat) * beat;
  const inThree = grid.compound || grid.triplets[hand].has(from / beat);
  if (n.end <= from + beat * 1.1) {
    for (const part of inThree ? [beat / 3, beat / 6] : [beat / 2, beat / 4]) {
      if ((n.tick - from) % part) continue;
      const end = n.tick + Math.max(1, Math.ceil((n.end - n.tick) / part - 0.3)) * part;
      return Math.min(end, from + beat);
    }
    return from + beat;
  }
  return Math.round(n.end / beat) * beat;
}

/** A hand's notes in one line, and a second for the ones held under or over it */
function voicesOf(notes: Placed[], grid: Grid, hand: Hand, close: number): Written[][] {
  const ticks = [...new Set(notes.map((n) => n.tick))].sort((a, b) => a - b);
  const after = new Map(ticks.map((t, i) => [t, ticks[i + 1] ?? close]));

  // Held well past the hand's next note, from a beat
  const held = notes.filter((n) => {
    const next = after.get(n.tick)!;
    return n.tick % grid.beat === 0 && next < close && n.end >= next + grid.beat * 0.6;
  });
  const barOf = (t: number) => Math.floor((t - grid.pickup) / grid.bar);
  const perBar = new Map<number, { all: number; held: number }>();
  for (const n of notes) {
    const count = perBar.get(barOf(n.tick)) ?? { all: 0, held: 0 };
    perBar.set(barOf(n.tick), count);
    count.all++;
    if (held.includes(n)) count.held++;
  }
  const second = new Set<Placed>();
  for (const n of held) {
    const count = perBar.get(barOf(n.tick))!;
    if (count.held > count.all * MOST_HELD) continue;
    // The hand's outer voice: the bass on the left, the tune on the right
    const meanwhile = notes.filter((m) => m.tick >= n.tick && m.tick < n.end - 1 && m !== n);
    if (meanwhile.every((m) => (hand === "left" ? m.midi > n.midi : m.midi < n.midi)))
      second.add(n);
  }

  const line = (mine: Placed[], isSecond: boolean): Written[] => {
    const groups = new Map<number, Placed[]>();
    for (const n of mine) groups.set(n.tick, [...(groups.get(n.tick) ?? []), n]);
    const starts = [...groups.keys()].sort((a, b) => a - b);
    return starts.map((tick, i) => {
      const group = groups.get(tick)!;
      const next = starts[i + 1] ?? close;
      const letGo = Math.max(...group.map((n) => n.end));
      const gap = next - tick;
      const joined =
        !isSecond &&
        (letGo - tick >= gap * LET_GO && gap <= grid.bar ? true : gap <= grid.beat / 2);
      const end = joined
        ? next
        : Math.min(next, Math.max(tidyEnd({ tick, end: letGo }, grid, hand), tick + 1));
      return { tick, end, pitches: [...new Set(group.map((n) => n.midi))] };
    });
  };
  const main = line(
    notes.filter((n) => !second.has(n)),
    false
  );
  return second.size ? [main, line([...second], true)] : [main];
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
  const step = "FCGDAEB"[(((place + 1) % 7) + 7) % 7];
  const alter = Math.floor((place + 1) / 7);
  const octave = (midi - alter - SEMITONES[step]) / 12 - 1;
  const sign = alter > 0 ? "^".repeat(alter) : alter < 0 ? "_".repeat(-alter) : "=";
  return (
    sign +
    (octave >= 5 ? step.toLowerCase() + "'".repeat(octave - 5) : step + ",".repeat(4 - octave))
  );
}

/** One voice of one bar */
function barText(
  voice: Written[],
  from: number,
  to: number,
  grid: Grid,
  triplets: Set<number>,
  fifths: number
): string {
  const { beat } = grid;
  interface Piece {
    tick: number;
    end: number;
    pitches: number[];
    tied: boolean;
  }
  const pieces: Piece[] = [];
  const inThree = (t: number) => triplets.has(Math.floor(t / beat));
  const add = (start: number, end: number, pitches: number[], tiedOn: boolean) => {
    let tick = start;
    while (tick < end) {
      let stop = end;
      const nextBeat = (Math.floor(tick / beat) + 1) * beat;
      if (stop > nextBeat) {
        // Whole beats go together, unless a triplet or a note off the beat is in the way
        const whole =
          tick % beat === 0 && !inThree(tick) ? Math.floor(end / beat) * beat : nextBeat;
        stop = Math.max(nextBeat, whole);
        for (let t = tick; t < stop; t += beat)
          if (inThree(t)) {
            stop = Math.max(t, nextBeat);
            break;
          }
        const dotted =
          tick % beat === 0 && end - tick === beat * 1.5 && !inThree(tick) && !inThree(nextBeat);
        const across =
          !grid.compound &&
          (tick % beat) * 2 === beat &&
          end - tick === beat &&
          !inThree(tick) &&
          !inThree(nextBeat);
        if (dotted || across) stop = end;
        // Five beats, or three from the second of four, aren't one note
        const count = (stop - tick) / beat;
        if (!grid.compound && Number.isInteger(count) && count > 4) stop = tick + 4 * beat;
        if (grid.compound && count === 3) stop = tick + 2 * beat;
      }
      pieces.push({ tick, end: stop, pitches, tied: pitches.length > 0 && (stop < end || tiedOn) });
      tick = stop;
    }
  };
  let at = from;
  for (const n of voice) {
    if (n.end <= from || n.tick >= to) continue;
    const start = Math.max(from, n.tick);
    if (start > at) add(at, start, [], false);
    add(start, Math.min(to, n.end), n.pitches, n.end > to);
    at = Math.min(to, n.end);
  }
  if (at < to) add(at, to, [], false);

  let text = "";
  let left = 0;
  pieces.forEach((p, i) => {
    if (p.tick % beat === 0) text += " ";
    const three = inThree(p.tick);
    if (three && left === 0) {
      const end = (Math.floor(p.tick / beat) + 1) * beat;
      while (pieces[i + left] && pieces[i + left].tick < end) left++;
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

function toAbc(
  title: string,
  notes: Placed[],
  grid: Grid,
  fifths: number,
  minor: boolean,
  bpm: number
): string {
  const last = Math.max(...notes.map((n) => n.tick));
  const bars = Math.floor((last - grid.pickup) / grid.bar) + 1;
  const close = grid.pickup + bars * grid.bar;
  const perBar = grid.bar / grid.beat;
  const metre = grid.compound ? `${perBar * 3}/8` : `${perBar}/4`;
  const names = ["Cb", "Gb", "Db", "Ab", "Eb", "Bb", "F", "C", "G", "D", "A", "E", "B", "F#", "C#"];
  const key = names[fifths + 7 + (minor ? 3 : 0)] ?? ["G#", "D#", "A#"][fifths - 5];
  const lines = [
    "X:1",
    `T:${title.replace(/[%\\\n]/g, " ")}`,
    `M:${metre}`,
    "L:1/32",
    `Q:${grid.compound ? "3/8" : "1/4"}=${bpm}`,
  ];
  lines.push("%%score {1 2}", `K:${key}${minor ? "m" : ""}`);
  (["right", "left"] as const).forEach((hand, i) => {
    const mine = notes.filter((n) => n.hand === hand);
    const voices = voicesOf(mine, grid, hand, close);
    const starts = [
      ...(grid.pickup ? [0] : []),
      ...Array.from({ length: bars + 1 }, (_, b) => grid.pickup + b * grid.bar),
    ];
    const [main, second = []] = voices;
    const split = (from: number, to: number) => second.some((n) => n.tick < to && n.end > from);
    const text = starts.slice(0, -1).map((from, b) => {
      const to = starts[b + 1];
      const two = split(from, to);
      // Where the voices change places a tie can't go on: the note ends there
      for (const n of main)
        if (hand === "right" && n.tick < to && n.end > to && split(to, starts[b + 2] ?? to) !== two)
          n.end = to;
      // The upper voice first
      const here = !two ? [main] : hand === "right" ? [second, main] : [main, second];
      return here.map((v) => barText(v, from, to, grid, grid.triplets[hand], fifths)).join(" & ");
    });
    lines.push(`V:${i + 1} clef=${i ? "bass" : "treble"}`, text.join(" |\n") + " |]");
  });
  return lines.join("\n");
}

// ── All of it ─────────────────────────────────────────────────────────────────

const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** null: no beat could be heard in it */
export function heardScore(id: string, title: string, all: HeardNote[]): MusicDocument | null {
  const heard = withoutGhosts(all);
  const rhythm = hearRhythm(heard);
  if (!rhythm) return null;
  const { notes, grid } = place(heard, rhythm);
  const { fifths, key } = keyOf(heard);
  const { beats } = rhythm;
  const quarters = grid.beat / QUARTER;
  const usual = median(beats.slice(1).map((b, i) => b - beats[i]));
  const abc = toAbc(title, notes, grid, fifths, key.scale === "minor", Math.round(60 / usual));
  const xml = abcToMusicXml(abc)?.xml;
  if (!xml) return null;
  const doc = playScore(id, title, xml);
  if (!doc.notes.length) return null;

  const tempoMap: TempoEvent[] = beats.slice(0, -1).map((b, i) => ({
    tick: i * grid.beat,
    bpm: (60 * quarters) / (beats[i + 1] - b),
  }));
  const struck = new Map(notes.map((n) => [`${n.tick}:${n.midi}`, n.heard]));
  const zero = beats[0];
  const performed: NoteEvent[] = doc.notes.map((n) => {
    const from = struck.get(`${n.startTick}:${n.midi}`);
    if (!from) return n;
    const startSeconds = Math.max(0, from.start - zero);
    return {
      ...n,
      velocity: from.velocity,
      startSeconds,
      endSeconds: Math.max(startSeconds + 0.05, from.end - zero),
    };
  });
  const timing = { ...doc, tempoMap, keySignature: key };
  const midi = buildEasierMidi(
    timing,
    performed.map((n) => ({
      midi: n.midi,
      tick: n.startTick,
      durationTick: n.durationTick,
      velocity: n.velocity,
      hand: n.hand as Hand,
    })),
    title
  );
  return {
    ...timing,
    midiBuffer: midi.slice().buffer as ArrayBuffer,
    notes: performed.sort((a, b) => a.startSeconds - b.startSeconds || a.midi - b.midi),
    totalDuration: performed.reduce((end, n) => Math.max(end, n.endSeconds), 0),
  };
}
