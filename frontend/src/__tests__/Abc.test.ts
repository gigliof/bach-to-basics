import { describe, expect, it } from "vitest";
import { abcToMusicXml } from "../utils/abc";
import { ornamentsOf } from "../utils/ornaments";
import { playScore } from "../utils/scoreDocument";
import { readScore } from "../utils/scoreXml";
import { load, perform } from "./scoreFixtures";

const xmlOf = (abc: string) => abcToMusicXml(abc)!.xml;
/** A tune in 4/4 and quarter notes, unless the header says otherwise */
const tune = (body: string, header = "M:4/4\nL:1/4\nK:C") =>
  xmlOf(`X:1\nT:Test\n${header}\n${body}\n`);
const play = (xml: string) => playScore("x", "x", xml);
/** "C4:0+480": pitch, start and length of each note */
const notes = (xml: string) =>
  play(xml).notes.map((n) => `${n.pitch}:${n.startTick}+${n.durationTick}`);
const pitches = (xml: string) =>
  play(xml)
    .notes.map((n) => n.pitch)
    .join(" ");
const lengths = (xml: string) => play(xml).notes.map((n) => n.durationTick);

/** alphaTab plays it as the app does, note for note */
function agrees(xml: string) {
  const mine = play(xml).notes.map((n) => `${n.startTick}:${n.midi}+${n.durationTick}`);
  const theirs = perform(xml).map((n) => `${n.startTick}:${n.midi}+${Math.round(n.durationTick)}`);
  expect(mine.sort()).toEqual(theirs.sort());
}

describe("abcToMusicXml", () => {
  it("reads a tune, its title, composer, key and metre", () => {
    const { title, xml } = abcToMusicXml(
      "X:1\nT:Twinkle & Co\nC:Trad.\nM:4/4\nL:1/4\nK:G\nGGdd|eed2|ccBB|AAG2|]\n"
    )!;
    expect(title).toBe("Twinkle & Co");
    expect(xml).toContain("<work-title>Twinkle &amp; Co</work-title>");
    expect(xml).toContain(`<creator type="composer">Trad.</creator>`);
    expect(xml).toContain("<fifths>1</fifths>");
    expect(pitches(xml)).toBe("G4 G4 D5 D5 E5 E5 D5 C5 C5 B4 B4 A4 A4 G4");
    expect(readScore(xml).parts[0]).toHaveLength(4);
    agrees(xml);
  });

  it("gives the first of several tunes, and nothing where there's no music", () => {
    const two = "X:1\nK:G\nGA|\n\nX:2\nK:C\nCDEF|\n";
    expect(pitches(xmlOf(two))).toBe("G4 A4");
    expect(pitches(xmlOf("X:1\nK:G\nGA|\nX:2\nK:C\nCDEF|"))).toBe("G4 A4");
    // Words after the tune aren't part of it
    expect(pitches(xmlOf("X:1\nK:C\nCD|\n\nA free cabbage"))).toBe("C4 D4");
    for (const text of [
      "",
      "hello, not music",
      "X:1\nT:No key\nCDEF|",
      "X:1\nK:C\n",
      "X:1\nK:C\nz4|",
    ])
      expect(abcToMusicXml(text), text).toBeNull();
  });

  it("has the standard's note length without an L: line", () => {
    const length = (metre: string) => lengths(xmlOf(`X:1\n${metre}K:C\nC|`))[0];
    expect(length("")).toBe(240);
    expect(length("M:4/4\n")).toBe(240);
    expect(length("M:C|\n")).toBe(240);
    expect(length("M:3/4\n")).toBe(240);
    expect(length("M:2/4\n")).toBe(120);
  });

  it("reads octaves and lengths", () => {
    expect(notes(tune("C,, C c c''|C2 C/ C// C3/4 C//|"))).toEqual([
      "C2:0+480",
      "C4:480+480",
      "C5:960+480",
      "C7:1440+480",
      "C4:1920+960",
      "C4:2880+240",
      "C4:3120+120",
      "C4:3240+360",
      "C4:3600+120",
    ]);
  });

  it("knows every key and mode", () => {
    const fifths = (key: string) => Number(/<fifths>(-?\d+)/.exec(xmlOf(`X:1\nK:${key}\nC|`))![1]);
    const keys = "C G Bb F#m Am Dmin Ador Amix D_mixolydian Ephr Flyd Bloc Gmajor Cb C#".split(" ");
    expect(keys.map((k) => fifths(k.replace("_", " ")))).toEqual([
      0, 1, -2, 3, 0, -1, 1, 2, 1, 0, 0, 0, 1, -7, 7,
    ]);
    expect(fifths("none")).toBe(0);
    expect(fifths("HP")).toBe(2);
    expect(fifths("G clef=bass")).toBe(1);
    expect(fifths("C bass")).toBe(0);
    // Signs of its own
    expect(pitches(xmlOf("X:1\nK:D exp ^f _b\nFGABc|"))).toBe("F#4 G4 A4 A#4 C5");
  });

  it("keeps an accidental to the end of the bar, and through a tie", () => {
    expect(pitches(tune("^FF=FF|F_B^^cd|"))).toBe("F#4 F#4 F4 F4 F4 A#4 D5 D5");
    expect(notes(tune("CCC^c-|cc CC|")).slice(3, 5)).toEqual(["C#5:1440+960", "C5:2400+480"]);
  });

  it("reads broken rhythm, tuplets and ties", () => {
    expect(lengths(tune("C>D C<D C>>D|"))).toEqual([720, 240, 240, 720, 840, 120]);
    expect(lengths(tune("(3CDE C2|"))).toEqual([320, 320, 320, 960]);
    expect(lengths(tune("(3:2:2C2D C2|"))).toEqual([640, 320, 960]);
    expect(lengths(tune("(2CDE|", "M:6/8\nL:1/8\nK:C"))).toEqual([360, 360, 240]);
    expect(lengths(tune("C4-|C2 z2|"))).toEqual([2880]);
    for (const body of [
      "(3CDE (3C/D/E/ C|",
      "(5C/D/E/F/G/ C2|",
      "C5/2-C3/2|C5/2C3/2|",
      "[CEG]>[DF] [C2E2]|",
    ])
      agrees(tune(body));
  });

  it("reads chords, grace notes and chord names", () => {
    const xml = tune(`"Am"[A,CE]2 "D7/F#"{/d}[DF]2|"G#m7b5"C2 "^slow"D "N.C."E|`);
    expect(pitches(xml)).toBe("A3 C4 E4 D5 D4 F4 C4 D4 E4");
    expect(xml).toContain(`<root-step>A</root-step></root><kind text="m">minor</kind>`);
    expect(xml).toContain("<bass-step>F</bass-step><bass-alter>1</bass-alter>");
    expect(xml).toContain(`<root-alter>1</root-alter></root><kind text="m7b5">half-diminished`);
    expect(xml).toContain("<words>slow</words>");
    expect(xml).toContain("<words>N.C.</words>");
  });

  it("plays repeats and their endings, however they're written", () => {
    expect(pitches(tune("|:C4|1D4:|2E4|]"))).toBe("C4 D4 C4 E4");
    expect(pitches(tune("C4|[1D4:|[2E4||F4|"))).toBe("C4 D4 C4 E4 F4");
    expect(pitches(tune("|:C4::D4:|"))).toBe("C4 C4 D4 D4");
    expect(pitches(tune("|:C4\n:|:D4\n:|E4|"))).toBe("C4 C4 D4 D4 E4");
    expect(pitches(tune("|:C4|1D4:|2E4:|F4|"))).toBe("C4 D4 C4 E4 F4");
    expect(pitches(tune("C4:|D4|1E4:|2F4:|G4:|"))).toBe("C4 C4 D4 E4 D4 F4 G4 G4");
    expect(pitches(tune("C4|D4!fine!|E4!D.C.!|"))).toBe("C4 D4 E4 C4 D4");
    for (const body of [
      "|:C4|1D4:|2E4|]",
      "|:C4::D4:|",
      "C|DEFG|1ABc:|2ABG|]",
      "C4:|D4|1E4:|2F4:|G4:|",
    ])
      agrees(tune(body));
  });

  it("numbers the bars from one, and an upbeat zero", () => {
    const numbers = (xml: string) => [...xml.matchAll(/<measure number="(\d+)"/g)].map((m) => m[1]);
    expect(numbers(tune("CDEF|GABc|]"))).toEqual(["1", "2"]);
    expect(numbers(tune("G|CDEF|GABc|CDE|]"))).toEqual(["0", "1", "2", "3"]);
    // The two halves of a bar split by a repeat are one
    expect(numbers(tune("G|CDEF|CDE:|G|CDEF|CDE:|"))).toEqual(["0", "1", "2", "2", "3", "4"]);
    agrees(tune("G|CDEF|CDE:|G|CDEF|CDE:|"));
  });

  it("changes key, metre, length and tempo along the way", () => {
    const xml = tune("FFFF|[K:D]F[M:3/4]FF|\nM:2/4\nL:1/8\nK:C\nFF [L:1/4]F|");
    expect(pitches(xml)).toBe("F4 F4 F4 F4 F#4 F#4 F#4 F4 F4 F4");
    expect(lengths(xml).slice(-3)).toEqual([240, 240, 480]);
    const fast = play(tune("C4|[Q:1/2=60]C4|", "Q:3/8=40\nL:1/4\nK:C"));
    expect(fast.tempoMap.map((t) => t.bpm)).toEqual([60, 120]);
    expect(tune("C4|", `Q:"Allegro" 1/4=132\nL:1/4\nK:C`)).toContain("<words>Allegro</words>");
  });

  it("writes the signs, and plays the ornaments", () => {
    const xml = tune("TC .D !3!E HF|!p!MC PD ~E !>!F|");
    for (const tag of [
      "trill-mark",
      "staccato",
      "fermata",
      "mordent",
      "inverted-mordent",
      "turn",
      "accent",
      "p",
    ])
      expect(xml).toContain(`<${tag}/>`);
    const doc = play(xml);
    expect(doc.notes[2]!.finger).toBe(3);
    expect(ornamentsOf(doc).size).toBe(4);
    expect(tune("(CD (EF))|")).toContain(`<slur type="start" number="2"/>`);
  });

  it("puts two voices on a piano's two staves, one for each hand", () => {
    const body = "V:1\nc4|d4|\nV:2\nC,4|z4|";
    for (const header of ["", "V:1 clef=treble\nV:2 clef=bass\n"]) {
      const xml = tune(body, `M:4/4\nL:1/4\n${header}K:C`);
      expect(xml).toContain("<staves>2</staves>");
      expect(xml).toContain(`<clef number="2"><sign>F</sign>`);
      expect(play(xml).notes.map((n) => [n.pitch, n.hand])).toEqual([
        ["C3", "left"],
        ["C5", "right"],
        ["D5", "right"],
      ]);
      agrees(xml);
    }
    // In turns on one line, and four voices on two staves
    expect(pitches(tune("[V:1]c4|[V:2]C4|\n[V:1]d4|[V:2]D4|"))).toBe("C4 C5 D4 D5");
    const four = tune(
      "V:1\nc4|\nV:2\nE4|\nV:3\nG,4|\nV:4\nC,4|",
      "%%score {(1 2) (3 4)}\nM:4/4\nL:1/4\nK:C"
    );
    expect(play(four).notes.map((n) => n.hand)).toEqual(["left", "left", "right", "right"]);
    agrees(four);
  });

  it("fills in a voice that's shorter, and splits a bar in two with &", () => {
    agrees(tune("V:1\nc4|d4|e4|\nV:2\nC4|D2|"));
    const xml = tune("cdef & C4|g4|");
    expect(notes(xml).slice(0, 2)).toEqual(["C4:0+1920", "C5:0+480"]);
    agrees(xml);
  });

  it("rests for whole bars, and leaves out what isn't music", () => {
    const xml = tune("C4|Z2|C4|\nw:do re\n%%MIDI program 1\nC2 % a comment\\\n y D2|s:\nW:words");
    expect(notes(xml).map((n) => n.split("+")[0])).toEqual([
      "C4:0",
      "C4:5760",
      "C4:7680",
      "D4:8640",
    ]);
    expect(readScore(tune("Z99999999|C|")).parts[0]!.length).toBeLessThan(300);
  });

  it("survives anything", () => {
    const signs = "ABCdefg,'/234<>|:[](){}!^_=-~.\"z& \n%T";
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 400; i++) {
      const body = Array.from({ length: 60 }, () => signs[random(signs.length)]).join("");
      const made = abcToMusicXml(`X:1\nT:x\nM:4/4\nK:C\nC${body}`);
      if (!made) continue;
      expect(() => load(made.xml), body).not.toThrow();
      expect(play(made.xml).notes.length, body).toBeGreaterThan(0);
    }
  });
});
