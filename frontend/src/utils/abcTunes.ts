/**
 * The tunes in an ABC text: tunebooks hold many, each from its X: line on.
 * Kept apart from abc.ts, which reads one and is only loaded when needed.
 */
export interface AbcTune {
  title: string;
  /** What tells it from others with the same name: "Reel · 4/4 · G major" */
  details: string;
  /** The tune alone, with what the file sets for all of them */
  text: string;
}

/** ABC writes accents and signs like TeX: \'e, \u00e9, &eacute; */
const ACCENTS: Record<string, string> = {
  "'": "\u0301",
  "`": "\u0300",
  "^": "\u0302",
  '"': "\u0308",
  "~": "\u0303",
  c: "\u0327",
};
export const plainText = (text: string) =>
  text
    .replace(/\\u([0-9a-f]{4})/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\\(['`^"~c])([A-Za-z])/g, (_, a: string, letter: string) => letter + ACCENTS[a])
    .replace(/&amp;/g, "&")
    .replace(/\\([%&\\])/g, "$1")
    .normalize("NFC")
    .replace(/[\x00-\x1f\x7f]/g, "")
    .trim();

const MODES: Record<string, string> = {
  "": "major",
  maj: "major",
  ion: "major",
  m: "minor",
  min: "minor",
  aeo: "minor",
  dor: "dorian",
  phr: "phrygian",
  lyd: "lydian",
  mix: "mixolydian",
  loc: "locrian",
};

function keyName(field: string): string {
  const [, tonic, sign, mode] = /^([A-G])([#b]?)\s*([A-Za-z]*)/.exec(field) ?? [];
  if (!tonic) return "";
  const name = MODES[mode!.toLowerCase().slice(0, 3)] ?? "major";
  return `${tonic}${sign === "#" ? "♯" : sign === "b" ? "♭" : ""} ${name}`;
}

function tuneOf(lines: string[], shared: string[]): AbcTune {
  const field = (name: string) => {
    const line = lines.find((l) => l.startsWith(`${name}:`)) ?? "";
    return plainText(line.slice(2).replace(/(^|[^\\])%.*/, "$1"));
  };
  return {
    title: field("T") || "Untitled",
    details: [field("R"), field("M"), keyName(field("K"))].filter(Boolean).join(" · "),
    text: [...shared, ...lines].join("\n"),
  };
}

export function abcTunes(text: string): AbcTune[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n?|\n/);
  const starts = lines.flatMap((line, i) => (/^X:/.test(line) ? [i] : []));
  if (!starts.length) return [tuneOf(lines, [])];
  // Before the first tune, the file sets things for them all (M:, L:, %%...)
  const shared = lines.slice(0, starts[0]).filter((l) => /^(%%|[A-SU-Za-z]:)/.test(l));
  return starts
    .map((from, i) => lines.slice(from, starts[i + 1]))
    .filter((tune) => tune.some((l) => l.startsWith("K:")))
    .map((tune) => tuneOf(tune, shared));
}
