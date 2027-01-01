import { describe, expect, it } from "vitest";
import { packGrey, PAGE, writePdf } from "../utils/pdfFile";
import { layPages } from "../utils/scorePdf";

const strip = (height: number) => ({
  width: 1000,
  height,
  picture: { width: 1000, height, data: new Uint8Array([1, 2, 3]) },
});

describe("layPages", () => {
  it("never cuts a system in two, and keeps their order", () => {
    const strips = Array.from({ length: 23 }, () => strip(230));
    const pages = layPages(strips);
    expect(pages.flat().map((p) => p.picture)).toEqual(strips.map((s) => s.picture));
    expect(pages.length).toBeGreaterThan(2);
    for (const page of pages)
      page.forEach((p, i) => {
        expect(p.y + p.height).toBeLessThanOrEqual(PAGE.height - 41.9);
        if (i) expect(p.y).toBeGreaterThanOrEqual(page[i - 1]!.y + page[i - 1]!.height - 0.01);
      });
  });

  it("shrinks a system taller than a page", () => {
    const [first, ...more] = layPages([strip(4000)]);
    const only = first![0]!;
    expect(more).toHaveLength(0);
    expect(only.height).toBeLessThanOrEqual(PAGE.height - 83.9);
    expect(only.width / only.height).toBeCloseTo(0.25);
  });
});

describe("writePdf", () => {
  const read = async (blob: Blob) =>
    [...new Uint8Array(await blob.arrayBuffer())].map((c) => String.fromCharCode(c)).join("");

  it("says where each of its objects is", async () => {
    const pdf = await read(writePdf(layPages(Array.from({ length: 9 }, () => strip(400))), "A"));
    const table = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(table, table + 4)).toBe("xref");
    const starts = [...pdf.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(starts.length).toBeGreaterThan(9);
    starts.forEach((at, i) => expect(pdf.slice(at).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });

  it("keeps a title in any alphabet", async () => {
    const pdf = await read(writePdf(layPages([strip(100)]), "Für 夜"));
    expect(pdf).toContain("/Title <FEFF004600FC00720020591C>");
  });
});

describe("packGrey", () => {
  it("gives the same picture back", async () => {
    const grey = new Uint8Array([255, 0, 7, 255, 9, 7, 0, 0, 200]);
    const packed = await packGrey(grey, 3, 3);
    const rows = new Uint8Array(
      await new Response(
        new Blob([packed as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate"))
      ).arrayBuffer()
    );
    const back = new Uint8Array(9);
    for (let y = 0; y < 3; y++)
      for (let x = 0; x < 3; x++)
        back[y * 3 + x] = rows[y * 4 + 1 + x]! + (y ? back[(y - 1) * 3 + x]! : 0);
    expect(back).toEqual(grey);
  });
});
