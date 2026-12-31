import { describe, expect, it } from "vitest";
import DEMO from "../../public/demo.musicxml?raw";
import { extractXmlFromMxl } from "../utils/mxlExtract";
import { openError, scoreText, tameScore } from "../utils/openedFile";

const bytes = (...b: number[]) => new Uint8Array(b).buffer;

describe("files someone opens", () => {
  it("reads scores in UTF-8 and UTF-16", () => {
    expect(scoreText(new TextEncoder().encode("<é>").buffer as ArrayBuffer)).toBe("<é>");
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
