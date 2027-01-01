import { describe, expect, it } from "vitest";
import { fixScore, withScore, type ScoreFix } from "../utils/scoreFix";
import { placeOf } from "../utils/scoreWrite";
import { readScore, type ScoreNote } from "../utils/scoreXml";
import {
  FIXES,
  PLAIN_DEMO,
  Q,
  SCORE,
  find,
  fixed,
  heard,
  note,
  open,
  perform,
  written,
} from "./scoreFixtures";

const doc = open(SCORE);
const C5 = 35;
const spot = (bar: number, height: number, at: number | null, after = -1, staff = 0) => ({
  part: 0,
  staff,
  bar,
  height,
  at,
  after,
});
const place = (s: ReturnType<typeof spot>, ticks: number): ScoreFix => ({
  kind: "place",
  spot: s,
  ticks,
});
const same = (d: ReturnType<typeof open>) => heard(perform(d.musicXml!));
const restOf = (xml: string, bar: number, voice = "1") =>
  readScore(xml).notes.find((n) => n.bar === bar && n.voice === voice && !n.pitch)!.id;
const song = (...bars: string[]) =>
  SCORE.slice(0, SCORE.indexOf("<measure")) +
  bars.map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join("") +
  `</part></score-partwise>`;
const signs = (beats: number) =>
  `<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>${beats}</beats><beat-type>4</beat-type></time></attributes>`;

describe("adding a note", () => {
  it("turns a rest into one, heard every time it's played", () => {
    const { doc: d, id } = fixed(doc, restOf(SCORE, 0, "5"), { kind: "fill" });
    expect(written(d.musicXml!, 0, "5")).toEqual([
      "G3 half",
      "+B3 half",
      "B3 quarter",
      "D3 quarter",
    ]);
    expect(id).toBe(find(d.musicXml!, 0, "B3", 1));
    expect(d.notes).toHaveLength(doc.notes.length + 2);
    expect(heard(d.notes)).toEqual(same(d));
  });

  it("goes into part of a rest, and leaves the rest of it", () => {
    const d = fixed(doc, null, place(spot(0, C5 - 14, 2 * Q, 0, 1), Q / 2)).doc;
    expect(written(d.musicXml!, 0, "5").slice(2)).toEqual([
      "C3 eighth",
      "rest eighth",
      "D3 quarter",
    ]);
    const late = fixed(doc, null, place(spot(0, C5 - 14, 2.5 * Q, 2 * Q, 1), Q)).doc;
    expect(written(late.musicXml!, 0, "5").slice(2)).toEqual([
      "rest eighth",
      "C3 eighth",
      "D3 quarter",
    ]);
    expect(heard(late.notes)).toEqual(same(late));
  });

  it("makes a chord with the notes it's level with", () => {
    const { doc: d } = fixed(doc, null, place(spot(1, C5 - 5, 0), Q));
    expect(written(d.musicXml!, 1).slice(0, 2)).toEqual(["A4 quarter.", "+E4 quarter."]);
    expect(heard(d.notes)).toEqual(same(d));
    expect(fixScore(doc, null, place(spot(1, C5 - 2, 0), Q))).toEqual({
      why: "That note is already there.",
    });
  });

  it("goes between two notes, and those after it move along", () => {
    // An eighth is free at the end of this bar
    const d = fixed(doc, null, place(spot(3, C5 + 1, null, Q), Q / 2)).doc;
    expect(written(d.musicXml!, 3)).toEqual([
      "G4 quarter",
      "C5 quarter",
      "D5 eighth",
      "B4 eighth",
      "A4 quarter",
    ]);
    expect(heard(d.notes)).toEqual(same(d));
    expect(fixScore(doc, null, place(spot(0, C5, null, 0), Q / 2))).toEqual({
      why: "This bar is full: shorten or delete a note first.",
    });
  });

  it("takes the room of a rest before it when there's none after", () => {
    const short = fixed(doc, find(SCORE, 0, "D5"), { kind: "delete" }).doc;
    const d = fixed(short, null, place(spot(0, C5, null, 1.5 * Q), Q)).doc;
    expect(written(d.musicXml!, 0).slice(0, 4)).toEqual([
      "G5 eighth",
      "F♯5 eighth",
      "C5 quarter",
      "E5 quarter",
    ]);
    expect(heard(d.notes)).toEqual(same(d));
  });

  it("follows the key and the accidentals before it", () => {
    const d = fixed(doc, null, place(spot(1, C5 + 3, 0), Q)).doc; // F5 in G major
    expect(written(d.musicXml!, 1)[1]).toBe("+F♯5 quarter.");
    expect(d.musicXml).not.toContain("<accidental>");
  });

  it("goes in an empty staff", () => {
    const xml = song(
      signs(4).replace("</attributes>", "<staves>2</staves></attributes>") + note("C5", 16)
    );
    const d = fixed(open(xml), null, place(spot(0, C5 - 14, 0, -1, 1), Q)).doc;
    expect(written(d.musicXml!, 0, "5")).toEqual(["C3 quarter"]);
    expect(heard(d.notes)).toEqual(same(d));
  });
});

describe("ties, triplets and hands", () => {
  const xml = song(
    signs(4) +
      note("C5", 4) +
      note("C5", 2) +
      note("D5", 2) +
      note("E5", 2) +
      note("G5", 2) +
      note("E5", 4),
    note("E5", 8) + note("rest", 8)
  );
  const plain = open(xml);

  it("ties a note to the next, over the bar line too, and unties it", () => {
    for (const [bar, name, nth] of [
      [0, "C5", 0],
      [0, "E5", 1],
    ] as const) {
      const d = fixed(plain, find(xml, bar, name, nth), { kind: "tie" });
      expect(d.doc.notes).toHaveLength(plain.notes.length - 1);
      expect(heard(d.doc.notes)).toEqual(same(d.doc));
      const off = fixed(d.doc, d.id, { kind: "tie" }).doc;
      expect(off.musicXml).toBe(xml);
      expect(heard(off.notes)).toEqual(heard(plain.notes));
    }
    expect(fixScore(plain, find(xml, 0, "D5"), { kind: "tie" })).toHaveProperty("why");
  });

  it("makes a triplet and takes it apart", () => {
    const d = fixed(plain, find(xml, 0, "D5"), { kind: "triplet" });
    expect(heard(d.doc.notes)).toEqual(same(d.doc));
    const notes = readScore(d.doc.musicXml!).notes.filter((n) => n.bar === 0);
    expect(notes.map((n) => Math.round(n.duration))).toEqual([960, 480, 320, 320, 320, 960, 480]);
    const off = fixed(d.doc, find(d.doc.musicXml!, 0, "G5"), { kind: "triplet" }).doc;
    expect(heard(off.notes)).toEqual(heard(plain.notes));
    expect(readScore(off.musicXml!).notes.some((n) => n.tuplet)).toBe(false);
  });

  it("has no rest to leave when the bar had too much", () => {
    // Three eighths of a triplet read as plain ones
    const long = song(
      signs(3) + note("C5", 4) + note("D5", 2) + note("E5", 2) + note("F5", 2) + note("G5", 4),
      note("C5", 12)
    );
    const was = open(long.replace("<beats>3</beats>", "<beats>4</beats>"));
    // Played as music21 does: the next bar starts where the long one ends
    const at = was.notes.map((n, i) => (i < 5 ? n : { ...n, startTick: 1680, startSeconds: 1.75 }));
    const d = fixed({ ...was, musicXml: long, notes: at }, find(long, 0, "D5"), {
      kind: "triplet",
    }).doc;
    expect(readScore(d.musicXml!).notes.some((n) => !n.pitch)).toBe(false);
    expect(heard(d.notes)).toEqual(same(d));
  });

  it("gives a note to the other hand", () => {
    const handed = {
      ...doc,
      notes: doc.notes.map((n) => ({
        ...n,
        hand: n.midi > 66 ? ("right" as const) : ("left" as const),
        finger: 1 as const,
      })),
    };
    const id = find(SCORE, 3, "C5");
    const { doc: d, id: now } = fixed(handed, id, { kind: "hand" });
    const moved = readScore(d.musicXml!).byId.get(now!)!;
    expect([moved.staff, moved.offset, moved.duration]).toEqual([1, Q, Q]);
    expect(heard(d.notes)).toEqual(same(d));
    const other = d.notes.filter((n, i) => n.hand !== handed.notes[i]!.hand);
    expect(other.map((n) => [n.midi, n.hand, n.finger])).toEqual([[72, "left", null]]);
    const again = fixed(d, now, { kind: "hand" }).doc;
    expect(heard(again.notes)).toEqual(heard(doc.notes));
  });
});

describe("time and key signatures", () => {
  it("keeps the bar lines and moves what comes after", () => {
    const xml = song(
      signs(4) + note("C5", 4) + note("D5", 4) + note("E5", 4),
      note("F5", 8) + note("G5", 4),
      note("A5", 12)
    );
    const { doc: d } = fixed(open(xml), null, { kind: "time", from: null, beats: 3, type: 4 });
    expect(d.notes.map((n) => n.startTick)).toEqual([0, 480, 960, 1440, 2400, 2880]);
    expect(heard(d.notes)).toEqual(same(d));
    expect(d.timeSignatures).toEqual([{ tick: 0, numerator: 3, denominator: 4 }]);
    const wide = fixed(d, null, { kind: "time", from: 1, beats: 4, type: 4 }).doc;
    expect(written(wide.musicXml!, 1)).toEqual(["F5 half", "G5 quarter", "rest quarter"]);
    expect(heard(wide.notes)).toEqual(same(wide));
    expect(wide.timeSignatures[1]).toEqual({ tick: 1440, numerator: 4, denominator: 4 });
    const was = withScore(wide, wide.scoreSnapshot!);
    expect(was.timeSignatures).toEqual([{ tick: 0, numerator: 4, denominator: 4 }]);
  });

  it("says which bar doesn't fit", () => {
    expect(fixScore(doc, null, { kind: "time", from: null, beats: 3, type: 4 })).toEqual({
      why: "Bar 1 has notes past 3/4: shorten or delete them first.",
    });
  });

  it("moves the tempo changes with their bars", () => {
    const xml = song(signs(4) + note("C5", 12), note("D5", 12), note("E5", 12));
    const slow = {
      ...open(xml),
      tempoMap: [
        { tick: 0, bpm: 120 },
        { tick: 3840, bpm: 60 },
      ],
    };
    const { doc: d } = fixed(slow, null, { kind: "time", from: null, beats: 3, type: 4 });
    expect(d.tempoMap[1]).toEqual({ tick: 2880, bpm: 60 });
    expect(d.notes[2]!.startSeconds).toBeCloseTo(3);
  });

  it("sounds the notes in the new key, but not those with their own accidental", () => {
    const sharp = fixed(doc, find(SCORE, 0, "G5"), { kind: "alter", alter: 1 }).doc;
    const { doc: d } = fixed(sharp, null, { kind: "key", from: null, fifths: -1 });
    expect(written(d.musicXml!, 0).slice(1, 3)).toEqual(["G♯5 eighth", "F5 eighth"]);
    expect(written(d.musicXml!, 0, "2")[0]).toBe("B♭4 half");
    expect(heard(d.notes)).toEqual(same(d));
    expect(d.musicXml!.match(/<accidental>/g)).toHaveLength(1);
    expect(d.keySignature).toEqual({ key: "F", scale: "major" });
    const later = fixed(doc, null, { kind: "key", from: 3, fifths: 0 }).doc;
    expect(later.musicXml!.match(/<key>/g)).toHaveLength(2);
  });
});

describe("whatever is added", () => {
  const others: ScoreFix[] = [
    ...FIXES,
    { kind: "tie" },
    { kind: "triplet" },
    { kind: "hand" },
    { kind: "fill" },
  ];
  const spots = (n: ScoreNote): ScoreFix[] =>
    [n.offset, null].flatMap((at) =>
      [Q, Q / 2, Q / 4].map((ticks) =>
        place(spot(n.bar, n.staff ? 22 : 36, at, n.offset, n.staff), ticks)
      )
    );
  const signatures: ScoreFix[] = [null, 2].flatMap((from) => [
    { kind: "time" as const, from, beats: 4, type: 4 },
    { kind: "time" as const, from, beats: 5, type: 4 },
    { kind: "time" as const, from, beats: 3, type: 4 },
    { kind: "key" as const, from, fifths: 2 },
    { kind: "key" as const, from, fifths: -3 },
  ]);

  it("leaves the sheet and what's played the same", { timeout: 60_000 }, () => {
    let made = 0;
    for (const xml of [SCORE, PLAIN_DEMO]) {
      const was = open(xml);
      const notes = readScore(xml).notes;
      const all = [
        ...notes.flatMap((n) =>
          [...others.slice(FIXES.length), ...spots(n)].map((f) => ({ n, f }))
        ),
        ...signatures.map((f) => ({ n: notes[0], f })),
      ];
      for (const [i, { n, f }] of all.entries()) {
        if (xml === PLAIN_DEMO && i % 11 && f.kind !== "time" && f.kind !== "key") continue;
        const r = fixScore(was, n!.id, f);
        if ("why" in r) continue;
        made++;
        const label = `bar ${n!.bar} note ${n!.id} ${JSON.stringify(f)}`;
        expect(heard(r.doc.notes), label).toEqual(same(r.doc));
      }
    }
    expect(made).toBeGreaterThan(150);
  });

  it("stays right after one on top of another", () => {
    for (const [seed0, xml] of [
      [11, SCORE],
      [5, PLAIN_DEMO],
    ] as const) {
      let song = open(xml);
      let seed: number = seed0;
      const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
      for (let i = 0; i < 120; i++) {
        const { notes } = readScore(song.musicXml!);
        const n = notes[pick(notes.length)]!;
        const all = [
          ...others,
          ...others.slice(FIXES.length),
          ...spots(n),
          ...signatures.slice(3, 5),
        ];
        const fix = all[pick(all.length)]!;
        const r = fixScore(song, n.id, fix);
        if ("why" in r) continue;
        const label = `${i}: bar ${n.bar} ${n.pitch ? placeOf(n.staff, n.pitch) : "rest"} ${JSON.stringify(fix)}`;
        expect(heard(r.doc.notes), label).toEqual(same(r.doc));
        song = r.doc;
      }
      expect(heard(withScore(song, song.scoreSnapshot!).notes)).toEqual(heard(perform(xml)));
    }
  });
});
