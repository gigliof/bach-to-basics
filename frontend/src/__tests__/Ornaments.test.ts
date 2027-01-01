import { describe, expect, it } from "vitest";
import { ornamentNotes, ornamentsOf } from "../utils/ornaments";
import { playScore } from "../utils/scoreDocument";
import { DEMO, perform } from "./scoreFixtures";

const around = { upper: 62, lower: 59 };
const pitches = (...args: Parameters<typeof ornamentNotes>) =>
  ornamentNotes(...args).map((n) => n.midi);

describe("ornamentNotes", () => {
  it("plays each kind with its own notes, ending on the written one", () => {
    expect(pitches("mordent", 60, around, 1)).toEqual([60, 59, 60]);
    expect(pitches("inverted-mordent", 60, around, 1)).toEqual([60, 62, 60]);
    expect(pitches("turn", 60, around, 1)).toEqual([62, 60, 59, 60]);
    expect(pitches("inverted-turn", 60, around, 1)).toEqual([59, 60, 62, 60]);
    expect(pitches("trill", 60, around, 0.5)).toEqual([60, 62, 60, 62, 60]);
  });

  it("is quick, and leaves the rest of the note to the written one", () => {
    expect(ornamentNotes("mordent", 60, around, 2).at(-1)!.at).toBeCloseTo(0.18);
    const turn = ornamentNotes("delayed-turn", 60, around, 2);
    expect(turn[0]).toEqual({ midi: 60, at: 0 });
    expect(turn[1]!.at).toBeCloseTo(2 - 4 * 0.09);
    const trill = ornamentNotes("trill", 60, around, 4);
    expect(trill.length % 2).toBe(1);
    expect(trill.length).toBeGreaterThan(35);
  });

  it("starts trills from above when asked, still ending on the written note", () => {
    expect(pitches("trill", 60, around, 0.5, true)).toEqual([62, 60, 62, 60]);
    expect(pitches("trill", 60, around, 0.15, true)).toEqual([62, 60]);
    const long = ornamentNotes("trill", 60, around, 4, true);
    expect([long[0]!.midi, long.at(-1)!.midi, long.length % 2]).toEqual([62, 60, 0]);
    expect(long.at(-1)!.at).toBeLessThan(4);
    expect(ornamentNotes("trill", 60, around, 0.1, true)).toEqual([]);
    expect(pitches("mordent", 60, around, 1, true)).toEqual([60, 59, 60]);
  });

  it("fits in a short note, and leaves the shortest alone", () => {
    const short = ornamentNotes("mordent", 60, around, 0.15);
    expect(short.map((n) => Math.round(n.at * 1000))).toEqual([0, 50, 100]);
    expect(ornamentNotes("trill", 60, around, 0.1)).toEqual([]);
  });
});

describe("ornamentsOf", () => {
  const note = (step: string, octave: number, more = "", { alter = 0, chord = false } = {}) =>
    `<note>${chord ? "<chord/>" : ""}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch>` +
    `<duration>1</duration><voice>1</voice>${more && `<notations><ornaments>${more}</ornaments></notations>`}</note>`;
  const play = (bar: string, fifths = 0, after = "") => {
    const doc = playScore(
      "x",
      "x",
      `<score-partwise><part id="P1"><measure><attributes><divisions>1</divisions><key><fifths>${fifths}</fifths></key></attributes>${bar}</measure>${after}</part></score-partwise>`
    );
    const ornaments = ornamentsOf(doc);
    return doc.notes.map((n) => ornaments.get(n.id)?.map((o) => o.midi) ?? n.midi);
  };

  it("takes the neighbours from the key", () => {
    expect(play(note("B", 4, "<inverted-mordent/>"))).toEqual([[71, 72, 71]]);
    expect(play(note("B", 4, "<inverted-mordent/>"), 2)).toEqual([[71, 73, 71]]);
    expect(play(note("C", 5, "<mordent/>"))).toEqual([[72, 71, 72]]);
    expect(play(note("C", 5, "<mordent/>"), -3)).toEqual([[72, 70, 72]]);
  });

  it("follows what the bar has altered, and the signs written with it", () => {
    expect(play(note("F", 4, "", { alter: 1 }) + note("G", 4, "<mordent/>"))).toEqual([
      66,
      [67, 66, 67],
    ]);
    expect(
      play(note("G", 4, `<mordent/><accidental-mark placement="below">sharp</accidental-mark>`))
    ).toEqual([[67, 66, 67]]);
    // Only up to the end of the bar
    expect(
      play(note("F", 4, "", { alter: 1 }), 0, `<measure>${note("G", 4, "<mordent/>")}</measure>`)
    ).toEqual([66, [67, 65, 67]]);
  });

  it("is played by the top note of a chord, each time it's repeated", () => {
    const bar =
      note("C", 4, "<mordent/>") +
      note("E", 4, "", { chord: true }) +
      `<barline><repeat direction="backward"/></barline>`;
    expect(play(bar)).toEqual([60, [64, 62, 64], 60, [64, 62, 64]]);
  });

  it("leaves alone a note the playback has played out already", () => {
    const doc = playScore(
      "x",
      "x",
      `<score-partwise><part id="P1"><measure><attributes><divisions>1</divisions></attributes>${note("C", 5, "<trill-mark/>")}</measure></part></score-partwise>`
    );
    const [n] = doc.notes;
    expect(ornamentsOf(doc).size).toBe(1);
    expect(ornamentsOf({ ...doc, notes: [{ ...n!, durationTick: 60 }] }).size).toBe(0);
    expect(ornamentsOf({ ...doc, musicXml: null }).size).toBe(0);
  });

  it("reads the demo's like alphaTab", () => {
    const xml = DEMO.replace(/<note>\s*<grace[\s\S]*?<\/note>/g, "");
    const doc = playScore("x", "x", xml);
    const ornaments = ornamentsOf(doc);
    expect(ornaments.size).toBeGreaterThan(3);
    const theirs = perform(xml);
    for (const n of doc.notes) {
      const mine = ornaments.get(n.id);
      if (!mine) continue;
      const quick = theirs.filter(
        (t) =>
          t.startTick >= n.startTick &&
          t.startTick < n.startTick + n.durationTick / 2 &&
          Math.abs(t.midi - n.midi) <= 2
      );
      expect(
        quick.map((t) => t.midi),
        n.id
      ).toEqual(expect.arrayContaining([mine[1]!.midi]));
    }
  });
});
