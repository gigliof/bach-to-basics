import { describe, it, expect } from "vitest";
import {
  looksLikeAudio,
  sampleAlternatives,
  withSampleFallback,
  type SampleResponse,
} from "../utils/sampleStorage";

const bytes = (...parts: (string | number[])[]) => {
  const out: number[] = [];
  for (const p of parts)
    out.push(...(typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p));
  return new Uint8Array(out).buffer;
};
const box = (type: string, body = 8) => [
  0,
  0,
  0,
  8 + body,
  ...[...type].map((c) => c.charCodeAt(0)),
  ...Array(body).fill(0),
];
const OGG = bytes("OggS", Array(20).fill(0));
const M4A = bytes(box("ftyp"), box("moov"), box("mdat"));
const M4A_TRUNCATED = bytes(box("ftyp"), box("mdat", 40));

const storage = (files: Record<string, ArrayBuffer>) => {
  const asked: string[] = [];
  return {
    asked,
    fetch: async (url: string): Promise<SampleResponse> => {
      asked.push(url);
      const buf = files[url];
      return {
        status: buf ? 200 : 404,
        arrayBuffer: async () => buf ?? new ArrayBuffer(0),
        json: async () => ({}),
        text: async () => "",
      };
    },
  };
};

describe("sample storage", () => {
  it("knows a complete audio file from a broken one", () => {
    expect(looksLikeAudio(OGG, "a.ogg")).toBe(true);
    expect(looksLikeAudio(M4A, "a.m4a")).toBe(true);
    expect(looksLikeAudio(M4A_TRUNCATED, "a.m4a")).toBe(false); // no moov box
    expect(looksLikeAudio(M4A, "a.ogg")).toBe(false);
  });

  it("tries the nearest dynamic layer first, then the other format", () => {
    expect(sampleAlternatives("x/057-A3-F.ogg")).toEqual([
      "x/057-A3-FF.ogg",
      "x/057-A3-MP.ogg",
      "x/057-A3-PP.ogg",
      "x/057-A3-F.m4a",
      "x/057-A3-FF.m4a",
      "x/057-A3-MP.m4a",
      "x/057-A3-PP.m4a",
    ]);
    expect(sampleAlternatives("x/C4.ogg")).toEqual(["x/C4.m4a"]);
    expect(sampleAlternatives("x/instrument.json")).toEqual([]);
  });

  it("plays a neighbouring sample when one is missing or broken", async () => {
    const s = storage({ "x/057-A3-F.m4a": M4A_TRUNCATED, "x/057-A3-FF.m4a": M4A });
    const res = await withSampleFallback(s).fetch("x/057-A3-F.m4a");
    expect(res.status).toBe(200);
    expect(s.asked).toEqual(["x/057-A3-F.m4a", "x/057-A3-FF.m4a"]);
  });

  it("uses a good sample straight away, and passes other files through", async () => {
    const s = storage({ "x/a.ogg": OGG });
    expect((await withSampleFallback(s).fetch("x/a.ogg")).status).toBe(200);
    expect((await withSampleFallback(s).fetch("x/i.json")).status).toBe(404);
    expect(s.asked).toEqual(["x/a.ogg", "x/i.json"]);
  });

  it("gives up with a 404 when nothing usable exists", async () => {
    const s = storage({});
    expect((await withSampleFallback(s).fetch("x/C4.ogg")).status).toBe(404);
    expect(s.asked).toEqual(["x/C4.ogg", "x/C4.m4a"]);
  });
});
