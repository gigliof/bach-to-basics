import { describe, expect, it } from "vitest";
import { scoreFromText } from "../utils/pasteScore";
import { fileKind } from "../utils/fileKinds";

describe("scoreFromText", () => {
  it("recognises ABC and names it from its title", () => {
    const abc = "X:1\nT:Twinkle, twinkle\nM:4/4\nK:G\nGGdd|eed2|";
    expect(scoreFromText(abc)).toEqual({ text: abc, fileName: "Twinkle, twinkle.abc" });
    expect(scoreFromText("X:1\nK:C\nCDEF|")?.fileName).toBe("Pasted tune.abc");
  });

  it("recognises MusicXML, with its title", () => {
    const xml =
      '<?xml version="1.0"?><score-partwise version="4.0"><movement-title>Minuet &amp; Trio</movement-title></score-partwise>';
    expect(scoreFromText(`  ${xml}\n`)?.fileName).toBe("Minuet & Trio.musicxml");
    expect(scoreFromText("<score-partwise></score-partwise>")?.fileName).toBe(
      "Pasted score.musicxml"
    );
  });

  it("leaves other text alone, and keeps titles safe as file names", () => {
    expect(scoreFromText("just some words")).toBeNull();
    expect(scoreFromText("K: not a tune")).toBeNull();
    expect(scoreFromText("")).toBeNull();
    expect(scoreFromText("T:a/b:c\nK:C\nC|")?.fileName).toBe("abc.abc");
  });

  it("opens .abc files", () => {
    expect(fileKind("tune.ABC")).toBe("abc");
  });
});
