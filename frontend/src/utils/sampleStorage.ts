/**
 * Sample fetching that survives missing or broken sample files.
 *
 * smplr downloads one file per sample, in one format (`.ogg` on Chrome,
 * `.m4a` on Safari), and a sample it can't load just stays silent. Upstream
 * sample sets have gaps: the CP80 electric piano lacks three `.ogg` files,
 * and its `057-A3-F.m4a` is truncated (no `moov` atom), so A3 played forte
 * was silent in every browser.
 *
 * When a sample is missing or isn't a playable file, this storage tries, in
 * order: the same note at the nearest dynamic layer in the same format (the
 * CP80 names files like `057-A3-F.ogg`, with layers PP, MP, F, FF), then the
 * same file in the other format, then the nearby layers in the other format.
 * Every browser that plays `.ogg` also decodes `.m4a`.
 */

/** What smplr's storage returns for a fetched file */
export type SampleResponse = {
  readonly status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
  json(): Promise<unknown>;
  text(): Promise<string>;
};
export type SampleStorage = { fetch: (url: string) => Promise<SampleResponse> };

const LAYERS = ["PP", "MP", "F", "FF"];

/** Other layers by closeness; at equal distance the louder one first */
function nearbyLayers(layer: string): string[] {
  const i = LAYERS.indexOf(layer);
  return LAYERS.filter((l) => l !== layer).sort((a, b) => {
    const da = Math.abs(LAYERS.indexOf(a) - i);
    const db = Math.abs(LAYERS.indexOf(b) - i);
    return da - db || LAYERS.indexOf(b) - LAYERS.indexOf(a);
  });
}

/** Files to try, in order, when an audio sample can't be used */
export function sampleAlternatives(url: string): string[] {
  const m = /^(.*)\.(ogg|m4a)$/i.exec(url);
  if (!m) return [];
  const [, base, ext] = m;
  const other = ext!.toLowerCase() === "ogg" ? "m4a" : "ogg";
  const layered = /^(.*-)(PP|MP|F|FF)$/.exec(base!);
  const neighbours = layered ? nearbyLayers(layered[2]!).map((l) => layered[1] + l) : [];
  return [
    ...neighbours.map((b) => `${b}.${ext}`),
    `${base}.${other}`,
    ...neighbours.map((b) => `${b}.${other}`),
  ];
}

const ascii = (bytes: Uint8Array, at: number, n: number) =>
  String.fromCharCode(...bytes.subarray(at, at + n));

/** Whether the bytes look like a complete Ogg or MP4 (m4a) audio file */
export function looksLikeAudio(buf: ArrayBuffer, url: string): boolean {
  const bytes = new Uint8Array(buf);
  if (bytes.length < 12) return false;
  if (/\.ogg$/i.test(url)) return ascii(bytes, 0, 4) === "OggS";
  if (/\.m4a$/i.test(url)) {
    if (ascii(bytes, 4, 4) !== "ftyp") return false;
    // A playable MP4 has a "moov" box among its top-level boxes
    const view = new DataView(buf);
    for (let at = 0; at + 8 <= bytes.length;) {
      const size = view.getUint32(at);
      if (ascii(bytes, at + 4, 4) === "moov") return true;
      if (size < 8) return false;
      at += size;
    }
    return false;
  }
  return true;
}

/** A response over bytes already read */
function bufferedResponse(status: number, buf: ArrayBuffer): SampleResponse {
  const text = () => new TextDecoder().decode(buf);
  return {
    status,
    arrayBuffer: async () => buf,
    text: async () => text(),
    json: async () => JSON.parse(text()),
  };
}

export function withSampleFallback(storage: SampleStorage): SampleStorage {
  const usable = async (url: string): Promise<SampleResponse | null> => {
    try {
      const res = await storage.fetch(url);
      if (res.status < 200 || res.status >= 300) return null;
      const buf = await res.arrayBuffer();
      return looksLikeAudio(buf, url) ? bufferedResponse(res.status, buf) : null;
    } catch {
      return null;
    }
  };
  return {
    fetch: async (url: string) => {
      // Not an audio sample (e.g. the instrument's JSON): fetch as usual
      if (!/\.(ogg|m4a)$/i.test(url)) return storage.fetch(url);
      const first = await usable(url);
      if (first) return first;
      for (const alt of sampleAlternatives(url)) {
        const res = await usable(alt);
        if (res) return res;
      }
      return bufferedResponse(404, new ArrayBuffer(0));
    },
  };
}
