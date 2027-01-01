/**
 * Studies by Bach, Burgmüller, Czerny and others: public domain scores that
 * come with the app (src/studies, see NOTICE), by level. Opening one makes
 * the piece from its score here, without the server (utils/scoreDocument.ts).
 */
import type { MusicDocument } from "@bach-to-basics/shared";
import { EXERCISE_ID_PREFIX } from "./exerciseId";
import { keyLabel } from "./exercises";
import type { Mode } from "./musicTheory";
import { extractXmlFromMxl } from "./mxlExtract";
import { scoreDocument } from "./scoreDocument";

export interface Study {
  kind: "study";
  /** Its file's name, too */
  file: string;
  /** 1 to 5: the app's own, easier to harder */
  level: number;
  /** The composer and the collection: "Burgmüller, Op. 100" */
  collection: string;
  /** "Arabesque, Op. 100 No. 2" */
  title: string;
  /** On its card, under the collection: "No. 2, Arabesque" */
  name: string;
  tonic: string;
  mode: Mode;
  metre: string;
  bars: number;
}

/** Level, number, key, time signature, bars and, for some, a name */
type Row = [
  level: number,
  number: number | null,
  key: string,
  metre: string,
  bars: number,
  name?: string,
];

/** Each collection: its files' names, the composer, the work and the studies */
const COLLECTIONS: [file: string, composer: string, work: string, rows: Row[]][] = [
  [
    "czerny-recreations",
    "Czerny",
    "100 Recreations",
    [
      [1, 1, "C major", "2/4", 24],
      [1, 2, "C major", "3/4", 24],
      [1, 3, "C major", "4/4", 16],
    ],
  ],
  [
    "czerny-op139",
    "Czerny",
    "Op. 139",
    [
      [1, 1, "C major", "4/4", 16],
      [1, 2, "C major", "4/4", 16],
    ],
  ],
  ["beyer-op101", "Beyer", "Op. 101", [[1, 38, "G major", "4/4", 16]]],
  [
    "gurlitt-op82",
    "Gurlitt",
    "Op. 82",
    [
      [1, null, "F major", "3/4", 32, "Andante"],
      [2, null, "A minor", "2/4", 16, "Allegretto"],
    ],
  ],
  [
    "duvernoy-op176",
    "Duvernoy",
    "Op. 176",
    [
      [2, 1, "C major", "4/4", 33],
      [2, 2, "C major", "4/4", 24],
      [2, 6, "G major", "4/4", 20],
      [2, 7, "F major", "4/4", 48],
      [2, 9, "D major", "4/4", 22],
      [2, 10, "D major", "4/4", 24],
      [2, 11, "G major", "4/4", 24],
      [2, 19, "Bb major", "4/4", 40],
    ],
  ],
  [
    "lemoine-op37",
    "Lemoine",
    "Op. 37",
    [
      [2, 1, "C major", "2/2", 16],
      [2, 4, "G major", "2/4", 22],
      [2, 6, "C major", "3/8", 40],
      [2, 7, "G major", "3/4", 54],
      [2, 12, "C major", "2/4", 30],
      [2, 17, "D major", "2/4", 24],
      [2, 18, "D minor", "3/4", 51],
      [2, 27, "G major", "2/4", 32],
      [2, 29, "F major", "2/4", 48],
      [3, 25, "F major", "3/4", 68],
      [3, 28, "C major", "6/8", 48],
      [3, 39, "E major", "2/4", 32],
      [3, 50, "Eb major", "2/4", 24],
    ],
  ],
  [
    "burgmuller-op100",
    "Burgmüller",
    "Op. 100",
    [
      [3, 2, "A minor", "2/4", 33, "Arabesque"],
      [3, 3, "G major", "6/8", 29, "Pastorale"],
      [3, 4, "C major", "4/4", 30, "Petite réunion"],
      [3, 7, "G major", "4/4", 16, "Courant limpide"],
      [3, 15, "C minor", "3/8", 80, "Ballade"],
      [3, 18, "E minor", "2/4", 31, "Inquiétude"],
      [3, 21, "G major", "4/4", 33, "Harmony of the Angels"],
    ],
  ],
  ["czerny-op599", "Czerny", "Op. 599", [[3, 63, "D major", "4/4", 16]]],
  [
    "heller-op45",
    "Heller",
    "Op. 45",
    [
      [3, 2, "A minor", "2/4", 89, "Avalanche"],
      [4, 19, "F major", "6/8", 40, "Spinning Song"],
    ],
  ],
  [
    "bach-invention",
    "Bach",
    "Two-Part Invention",
    [
      [4, 1, "C major", "4/4", 22],
      [4, 4, "D minor", "3/8", 52],
      [4, 5, "Eb major", "4/4", 32],
      [4, 8, "F major", "3/4", 34],
      [4, 11, "G minor", "4/4", 23],
      [4, 13, "A minor", "4/4", 25],
      [4, 15, "B minor", "4/4", 22],
    ],
  ],
  [
    "czerny-op299",
    "Czerny",
    "Op. 299",
    [
      [4, 1, "C major", "4/4", 22],
      [4, 2, "C major", "4/4", 21],
      [4, 5, "C major", "4/4", 52],
      [4, 6, "C major", "4/4", 32],
      [4, 7, "C major", "4/4", 45],
      [4, 9, "C major", "4/4", 71],
    ],
  ],
  [
    "czerny-op821",
    "Czerny",
    "Op. 821",
    [
      [4, 1, "C major", "4/4", 8],
      [4, 3, "C major", "4/4", 8],
      [4, 4, "C major", "6/8", 8],
      [4, 7, "F major", "4/4", 8],
      [4, 10, "F major", "2/4", 8],
      [4, 11, "Bb major", "4/4", 8],
    ],
  ],
  ["czerny-op849", "Czerny", "Op. 849", [[4, 26, "G minor", "2/4", 36]]],
  [
    "czerny-op740",
    "Czerny",
    "Op. 740",
    [
      [5, 1, "C major", "2/2", 83],
      [5, 2, "G major", "3/4", 91],
      [5, 3, "D major", "4/4", 75],
      [5, 4, "Bb major", "6/8", 114],
      [5, 8, "A minor", "2/2", 66],
      [5, 50, "G minor", "4/4", 79],
    ],
  ],
];

export const STUDY_LEVELS = [1, 2, 3, 4, 5];

export const STUDIES: Study[] = COLLECTIONS.flatMap(([file, composer, work, rows]) =>
  rows.map(([level, number, key, metre, bars, name]) => {
    const [tonic, mode] = key.split(" ") as [string, Mode];
    const inKey = `${keyLabel(tonic)} ${mode}`;
    const numbered = number ? `${work} No. ${number}` : work;
    return {
      kind: "study",
      file: `${file}-${number ? String(number).padStart(2, "0") : `${tonic.toLowerCase()}-${mode}`}`,
      level,
      collection: `${composer}, ${work}${composer === "Bach" ? "s" : ""}`,
      title: !name ? numbered : number ? `${name}, ${numbered}` : `${name} in ${inKey}, ${work}`,
      name: [number && `No. ${number}`, name].filter(Boolean).join(", "),
      tonic,
      mode,
      metre,
      bars,
    };
  })
);

const STUDY_ID_PREFIX = `${EXERCISE_ID_PREFIX}study:`;
export const studyId = (s: Study) => STUDY_ID_PREFIX + s.file;
export const isStudyId = (id: string) => id.startsWith(STUDY_ID_PREFIX);

/** "A minor · 2/4 · 33 bars" */
export const studySummary = (s: Study) =>
  `${keyLabel(s.tonic)} ${s.mode} · ${s.metre} · ${s.bars} bars`;

/** A level's studies under their collections, in the order they're shown */
export function levelStudies(level: number): [collection: string, studies: Study[]][] {
  const sections = new Map<string, Study[]>();
  for (const s of STUDIES)
    if (s.level === level) sections.set(s.collection, [...(sections.get(s.collection) ?? []), s]);
  return [...sections];
}

export const studyFromXml = (s: Study, xml: string): MusicDocument =>
  scoreDocument({
    id: studyId(s),
    title: s.title,
    keySignature: { key: s.tonic, scale: s.mode },
    xml,
  });

const FILES = import.meta.glob<string>("../studies/*.mxl", {
  query: "?url&no-inline",
  import: "default",
  eager: true,
});

/** The study as a piece, ready to open; throws if its score can't be fetched */
export async function loadStudy(s: Study): Promise<MusicDocument> {
  const res = await fetch(FILES[`../studies/${s.file}.mxl`]!);
  if (!res.ok) throw new Error(`Study not found: ${s.file}`);
  return studyFromXml(s, await extractXmlFromMxl(await res.arrayBuffer()));
}
