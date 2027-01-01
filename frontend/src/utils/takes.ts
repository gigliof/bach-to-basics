/**
 * What you played along with the song, kept as notes: how it's put together from
 * the keys pressed, its score, and how each bar went. (Kept in store/takes.ts)
 */
import type { MusicDocument, NoteEvent, SustainRange } from "@bach-to-basics/shared";
import { TEST_WINDOW_MS, TestScorer } from "../engine/TestScorer";
import type { TestHand, TestOrnament, TestResult } from "../engine/TestScorer";
import { NEAR_LINE, barsLabel, handNear, playedBars, type PlayedBar } from "./hardBars";

/** A key pressed; times are in seconds of the song, pitches as it's written (not transposed) */
export interface TakeNote {
  midi: number;
  start: number;
  end: number;
  velocity: number;
}

export interface Take {
  id: string;
  /** The version of the song it was played with */
  version: NonNullable<MusicDocument["version"]> | "original";
  /** When it was played (ISO) */
  at: string;
  /** It was a Test */
  test: boolean;
  hands: TestHand[];
  tempoPct: number;
  /** The part of the song it covers (seconds) */
  from: number;
  to: number;
  notes: TakeNote[];
  pedal: SustainRange[];
  result: TestResult;
}

// ── Putting one together ──────────────────────────────────────────────────────

/** What happened while the song played; `at` is in milliseconds of the clock */
export interface TakeLog {
  /** The notes of the song, as they started */
  song: {
    note: Pick<NoteEvent, "id" | "midi" | "hand" | "startSeconds">;
    at: number;
    ornament?: TestOrnament;
  }[];
  keys: { midi: number; velocity: number; at: number; up: number | null }[];
  pedal: { at: number; up: number | null }[];
  /** Playback's speed, 1 as written */
  speed: number;
  transpose: number;
  /** When it ended */
  end: number;
  /** It was paused, or went elsewhere, before the end of the song or the Test */
  cut: boolean;
  /** A Test's hands and result */
  test?: { hands: TestHand[]; result: TestResult };
}

/** Fewer right keys than this isn't a take: someone tried a key or two */
const FEWEST_RIGHT = 4;
/** No key for this long before the end: you had stopped playing (ms) */
const GAVE_UP_MS = 4000;
/** A hand with a smaller share of right notes wasn't being played */
const PLAYED_SHARE = 0.25;

type Ending = Pick<Take, "id" | "at" | "version">;

/** The take in a log; null if there's too little in it */
export function takeFrom(log: TakeLog, { id, at, version }: Ending): Take | null {
  const first = log.song[0];
  if (!first) return null;
  // (Keys tried during the count-in aren't part of it)
  const keys = log.keys.filter((k) => k.at >= first.at - TEST_WINDOW_MS);
  if (!keys.length) return null;
  const lastKey = Math.max(...keys.map((k) => k.at));
  const gaveUp = !log.test && log.end - lastKey > GAVE_UP_MS;
  const end = gaveUp ? lastKey + TEST_WINDOW_MS : log.end;
  const secondsAt = clockOf(log);
  const cut = log.cut || gaveUp;

  // You may come in later than the song, unless it's a Test
  const begin = log.test ? -Infinity : keys[0]!.at - TEST_WINDOW_MS;
  const song = log.song.filter((n) => n.at >= begin && n.at <= end);
  const score = (hands: readonly TestHand[]) =>
    scoreKeys({ ...log, song, keys }, hands, secondsAt, cut ? end : Infinity);
  const hands = log.test?.hands ?? handsPlayed(score(["left", "right"]));
  const result = log.test?.result ?? score(hands);
  if (result.correct < FEWEST_RIGHT) return null;

  const toWritten = (midi: number) => midi - log.transpose;
  return {
    id,
    at,
    version,
    test: !!log.test,
    hands,
    tempoPct: Math.round(log.speed * 100),
    from: song[0]?.note.startSeconds ?? 0,
    // (Nothing is settled yet about the last moment of one cut short)
    to: secondsAt(cut ? end - TEST_WINDOW_MS : end),
    notes: keys.map((k) => ({
      midi: toWritten(k.midi),
      velocity: k.velocity,
      start: secondsAt(k.at),
      end: Math.max(secondsAt(k.at) + SHORTEST, secondsAt(k.up ?? end)),
    })),
    pedal: log.pedal.map((p) => ({
      startSeconds: secondsAt(p.at),
      endSeconds: secondsAt(p.up ?? end),
    })),
    result: {
      ...result,
      wrongKeys: result.wrongKeys.map((k) => ({ ...k, midi: toWritten(k.midi) })),
    },
  };
}

/** Even a key only touched can be seen and heard (seconds) */
const SHORTEST = 0.05;

/** From the clock to the song: counted from the note that started last */
function clockOf({ song, speed }: TakeLog) {
  return (at: number) => {
    let low = 0;
    let high = song.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (song[middle]!.at <= at) low = middle;
      else high = middle - 1;
    }
    const last = song[low]!;
    const seconds = last.note.startSeconds + ((at - last.at) / 1000) * speed;
    return Math.max(0, Math.round(seconds * 1000) / 1000);
  };
}

function scoreKeys(
  { song, keys }: Pick<TakeLog, "song" | "keys">,
  hands: readonly TestHand[],
  secondsAt: (at: number) => number,
  end: number
): TestResult {
  const scorer = new TestScorer();
  const events = [
    ...song.map((n) => ({
      at: n.at,
      happen: () =>
        scorer.noteStarted(
          n.note,
          n.at,
          n.note.hand === "unknown" || hands.includes(n.note.hand),
          n.ornament
        ),
    })),
    ...keys.map((k) => ({
      at: k.at,
      happen: () => scorer.input(k.midi, k.at, secondsAt(k.at)),
    })),
  ].sort((a, b) => a.at - b.at);
  for (const e of events) e.happen();
  return scorer.finish(end);
}

/** The hands that were being played, by how much of each was right */
function handsPlayed({ byHand }: TestResult): TestHand[] {
  const there = (["left", "right"] as const).filter((h) => byHand[h].total > 0);
  const played = there.filter((h) => byHand[h].correct >= byHand[h].total * PLAYED_SHARE);
  return played.length ? played : there.length ? there : ["left", "right"];
}

// ── Looking at one ────────────────────────────────────────────────────────────

/** A take's notes as the song's own are, to be drawn and played, and which were wrong */
export function takeAsNotes(
  take: Take,
  doc: Pick<MusicDocument, "notes">
): { notes: NoteEvent[]; wrong: Set<string> } {
  const wrong = new Set<string>();
  const near = (TEST_WINDOW_MS / 1000) * Math.max(1, take.tempoPct / 100);
  const notes = take.notes.map((k, i): NoteEvent => {
    const id = `take-${i}`;
    const isWrong = take.result.wrongKeys.some(
      (w) => w.midi === k.midi && Math.abs(w.seconds - k.start) < 0.05
    );
    if (isWrong) wrong.add(id);
    let meant: NoteEvent | null = null;
    for (const n of doc.notes) {
      const off = Math.abs(n.startSeconds - k.start);
      if (n.midi !== k.midi || off > near) continue;
      if (!meant || off < Math.abs(meant.startSeconds - k.start)) meant = n;
    }
    return {
      id,
      midi: k.midi,
      pitch: "",
      startTick: 0,
      durationTick: 0,
      startSeconds: k.start,
      endSeconds: k.end,
      hand: meant?.hand ?? handNear(k.midi, k.start, doc.notes),
      finger: null,
      velocity: k.velocity,
      channel: 0,
    };
  });
  return { notes: notes.sort((a, b) => a.startSeconds - b.startSeconds), wrong };
}

/** A take's score in each bar it covers (0-100), by the bar's place in the score */
export function barScores(
  { result, hands, from, to }: Take,
  doc: Pick<MusicDocument, "notes">,
  bars: PlayedBar[]
): Map<number, number> {
  const missed = new Set(result.missedNotes);
  const counts = new Map<number, { right: number; all: number }>();
  const count = (seconds: number, right: boolean) => {
    const at = bars.find((b) => seconds >= b.start - NEAR_LINE && seconds < b.end - NEAR_LINE);
    if (!at) return;
    const c = counts.get(at.bar) ?? { right: 0, all: 0 };
    counts.set(at.bar, { right: c.right + (right ? 1 : 0), all: c.all + 1 });
  };
  for (const n of doc.notes) {
    if (n.startSeconds < from - NEAR_LINE || n.startSeconds >= to - NEAR_LINE) continue;
    if (n.hand === "unknown" || hands.includes(n.hand)) count(n.startSeconds, !missed.has(n.id));
  }
  for (const k of result.wrongKeys) count(k.seconds, false);
  return new Map([...counts].map(([bar, c]) => [bar, Math.round((c.right / c.all) * 100)]));
}

export interface Comparison {
  /** The older one first */
  then: Take;
  now: Take;
  /** Each bar that either covers (0-based); null: not played in that one */
  bars: { bar: number; then: number | null; now: number | null }[];
  /** The bar that got better by most, if any did */
  improved: number | null;
}

export function compareTakes(one: Take, other: Take, doc: MusicDocument): Comparison {
  const [then, now] = one.at <= other.at ? [one, other] : [other, one];
  const played = playedBars(doc);
  const a = barScores(then, doc, played);
  const b = barScores(now, doc, played);
  const bars = [...new Set([...a.keys(), ...b.keys()])]
    .sort((x, y) => x - y)
    .map((bar) => ({ bar, then: a.get(bar) ?? null, now: b.get(bar) ?? null }));
  let improved: number | null = null;
  let most = 0;
  for (const { bar, then: before, now: after } of bars) {
    if (before === null || after === null || after - before <= most) continue;
    most = after - before;
    improved = bar;
  }
  return { then, now, bars, improved };
}

/** The take to compare one with: the last one before it, else the next after */
export function takeToCompare(take: Take, all: Take[]): Take | null {
  const others = all.filter((t) => t.id !== take.id).sort((a, b) => a.at.localeCompare(b.at));
  return others.filter((t) => t.at <= take.at).pop() ?? others[0] ?? null;
}

// ── In words ──────────────────────────────────────────────────────────────────

/** "Today, 19:05", "Yesterday, 18:42", "28 December, 20:10" */
export function takeDate(iso: string, now = new Date()): string {
  const then = new Date(iso);
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const ago = Math.round((day(now) - day(then)) / 86_400_000);
  const time = then.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const date =
    ago === 0
      ? "Today"
      : ago === 1
        ? "Yesterday"
        : then.toLocaleDateString(undefined, {
            day: "numeric",
            month: "long",
            year: then.getFullYear() === now.getFullYear() ? undefined : "numeric",
          });
  return `${date}, ${time}`;
}

/** "both hands at 80%" */
export const howTaken = ({ hands, tempoPct }: Pick<Take, "hands" | "tempoPct">) =>
  `${hands.length === 2 ? "both hands" : `${hands[0]} hand`} at ${tempoPct}%`;

/** "Test · both hands · 80% speed · bars 5-8" */
export function takeInfo(take: Take, doc: Pick<MusicDocument, "notes">, bars: PlayedBar[]): string {
  const hands = take.hands.length === 2 ? "Both hands" : `${capitalHand(take.hands[0])} hand`;
  const parts = [hands, `${take.tempoPct}% speed`];
  if (take.test) parts.unshift("Test");
  const mine = doc.notes.filter((n) => n.hand === "unknown" || take.hands.includes(n.hand));
  const starts = mine.map((n) => n.startSeconds);
  const whole =
    take.from <= Math.min(...starts) + NEAR_LINE && take.to >= Math.max(...starts) - NEAR_LINE;
  const covered = [...barScores(take, doc, bars).keys()];
  if (!whole && covered.length) parts.push(barsLabel(Math.min(...covered), Math.max(...covered)));
  return parts.join(" · ");
}

const capitalHand = (h: TestHand | undefined) => (h === "left" ? "Left" : "Right");
