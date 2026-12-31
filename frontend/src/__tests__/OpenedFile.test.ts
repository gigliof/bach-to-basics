import { describe, expect, it } from "vitest";
import DEMO from "../../public/demo.musicxml?raw";
import { extractXmlFromMxl } from "../utils/mxlExtract";
import { checkedSong } from "../store/backupCheck";
import { playScore } from "../utils/scoreDocument";
import { openError, scoreText, tameScore } from "../utils/openedFile";

const bytes = (...b: number[]) => new Uint8Array(b).buffer;

describe("files someone opens", () => {
  it("reads scores in UTF-8 and UTF-16", () => {
    expect(scoreText(new TextEncoder().encode("<é>").buffer)).toBe("<é>");
    expect(scoreText(bytes(0xff, 0xfe, 0x3c, 0, 0xe9, 0))).toBe("<é");
    expect(scoreText(bytes(0xfe, 0xff, 0, 0x3c, 0, 0xe9))).toBe("<é");
    expect(scoreText(bytes())).toBe("");
  });

  it("leaves a real score alone", () => {
    expect(tameScore(DEMO)).toBe(DEMO);
    const usual = '<beats>3+2</beats><repeat direction="backward" times="4"/>';
    expect(tameScore(usual)).toBe(usual);
  });

  it("brings absurd numbers down", () => {
    expect(tameScore("<beats>1000000000</beats>")).toBe("<beats>99</beats>");
    expect(tameScore('<repeat direction="backward" times="1000000"/>')).toBe(
      '<repeat direction="backward" times="50"/>'
    );
  });

  it("only has notes a piano could play, whatever numbers are in the file", () => {
    const absurd = ["-5", "1e9", "1e308", "0", "0.0000001", "-1", "NaN", "abc", "Infinity", ""];
    for (const tag of ["octave", "alter", "duration", "divisions", "beats", "beat-type", "staff"])
      for (const value of absurd) {
        const xml = DEMO.replace(new RegExp(`<${tag}>[^<]*`, "g"), `<${tag}>${value}`);
        const doc = playScore("a", "Demo", tameScore(xml));
        const entry = { id: "a", title: "Demo" };
        // (A backup's check refuses notes that can't be played)
        if (doc.notes.length) expect(checkedSong({ entry, doc }), `${tag} ${value}`).not.toBeNull();
        expect(doc.totalDuration, `${tag} ${value}`).toBeLessThan(1e6);
      }
    for (const tempo of ["0.0000001", "999999999"]) {
      const doc = playScore("a", "Demo", DEMO.replace(/tempo="[^"]*"/g, `tempo="${tempo}"`));
      expect(doc.tempoMap.every((t) => t.bpm >= 5 && t.bpm <= 1000)).toBe(true);
    }
  });

  it("refuses a score of too many bars, counting each part's", () => {
    const part = (n: number) => `<part id="P">${"<measure></measure>".repeat(n)}</part>`;
    expect(() => tameScore(part(5000) + part(5000))).not.toThrow();
    expect(() => tameScore(part(5001))).toThrow(/too long/);
  });

  it("says what's wrong without the browser's own words", () => {
    expect(openError(new TypeError("x is undefined"))).toMatch(/damaged/);
    expect(openError(new Error("TypeError: x is undefined"))).toMatch(/damaged/);
    expect(openError(new Error("This score is too long."))).toBe("This score is too long.");
  });

  it("tells a damaged .mxl by an error it can catch", async () => {
    await expect(extractXmlFromMxl(bytes(1, 2, 3))).rejects.toThrow(/compressed MusicXML/);
  });
});
