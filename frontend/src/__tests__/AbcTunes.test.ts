import { describe, expect, it } from "vitest";
import { abcToMusicXml } from "../utils/abc";
import { abcTunes } from "../utils/abcTunes";
import { describePasted, scoreFromPasteBox } from "../utils/pasteScore";

const BOOK = `%abc-2.1
M:6/8
L:1/8
O:Ireland

X:1
T:The First Jig
R:Jig
K:Gmaj
GAB dBG|

X:2
T:The Second One % a comment
R:Reel
M:4/4
K:Edor
EFGA BAGF|

X:3
C:only words, no key

X:4
T:Cr\\'epuscule
K:Bb
BcB d2B|`;

describe("abcTunes", () => {
  it("lists the tunes, with what tells them apart", () => {
    expect(abcTunes(BOOK).map(({ title, details }) => [title, details])).toEqual([
      ["The First Jig", "Jig · G major"],
      ["The Second One", "Reel · 4/4 · E dorian"],
      ["Crépuscule", "B♭ major"],
    ]);
  });

  it("opens each on its own, with what the file sets for all", () => {
    const [first, second, last] = abcTunes(BOOK).map((t) => abcToMusicXml(t.text)!);
    expect(first!.title).toBe("The First Jig");
    expect(first!.xml).toMatch(/<beats>6<\/beats>\s*<beat-type>8</);
    expect(second!.xml).toMatch(/<beats>4<\/beats>\s*<beat-type>4</);
    expect(second!.title).toBe("The Second One");
    expect(last!.xml).toContain("<fifths>-2</fifths>");
    expect(first!.xml.match(/<note\b/g)).toHaveLength(6);
  });

  it("gives a single tune as it is, with or without a number", () => {
    const one = "T:Alone\nK:C\nCDEF|";
    expect(abcTunes(one)).toEqual([{ title: "Alone", details: "C major", text: one }]);
    expect(abcTunes(`X:7\r\n${one}`)).toHaveLength(1);
    expect(abcTunes("X:1\nK:Am\nA|")[0]).toMatchObject({ title: "Untitled", details: "A minor" });
    expect(abcTunes("X:1\nno key here")).toEqual([]);
  });

  it("is counted by the Paste music box", () => {
    expect(describePasted(BOOK)).toBe("ABC: 3 tunes");
    expect(abcTunes(scoreFromPasteBox(BOOK)!.text)).toHaveLength(3);
  });
});
