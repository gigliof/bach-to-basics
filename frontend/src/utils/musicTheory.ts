/** Keys, scales and spelling, for the exercises the app writes. */

export const LETTERS = "CDEFGAB";
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const FIFTHS_ORDER = ["F", "C", "G", "D", "A", "E", "B"];

export type Mode = "major" | "minor";
export type MinorForm = "harmonic" | "melodic" | "natural";

/** Semitones above the tonic of each step */
export const SCALE_STEPS: Record<"major" | MinorForm, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  natural: [0, 2, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  melodic: [0, 2, 3, 5, 7, 9, 11],
};

/** A written pitch: how it sounds and how it's spelt */
export interface Pitch {
  midi: number;
  step: string;
  alter: number;
  octave: number;
}

const alterOf = (name: string) => (name.endsWith("#") ? 1 : name.endsWith("b") ? -1 : 0);

export const tonicPc = (tonic: string) =>
  (LETTER_PC[LETTERS.indexOf(tonic[0]!)]! + alterOf(tonic) + 12) % 12;

/** Sharps (positive) or flats (negative) in the key signature */
export function keyFifths(tonic: string, mode: Mode): number {
  return FIFTHS_ORDER.indexOf(tonic[0]!) - 1 + 7 * alterOf(tonic) - (mode === "minor" ? 3 : 0);
}

/** A pitch written with a given letter: 61 on "C" is C4 with a sharp */
export function spell(midi: number, letter: string): Pitch {
  const natural = LETTER_PC[LETTERS.indexOf(letter)]!;
  const alter = ((((midi - natural) % 12) + 18) % 12) - 6;
  return { midi, step: letter, alter, octave: (midi - alter - natural) / 12 - 1 };
}

/** The letter `steps` above the tonic's */
export const letterAbove = (tonic: string, steps: number) =>
  LETTERS[(((LETTERS.indexOf(tonic[0]!) + steps) % 7) + 7) % 7];

/** "F#" -> "F♯" */
export const keyLabel = (name: string) => name.replace("#", "♯").replace(/(?<=.)b/, "♭");

/** The name of a pitch without its octave: "B♭" */
export const pitchLabel = ({ step, alter }: Pick<Pitch, "step" | "alter">) =>
  step + (alter > 0 ? (alter === 2 ? "𝄪" : "♯") : alter < 0 ? "♭".repeat(-alter) : "");

const SHARPS = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const FLATS = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
/** The name of a key, "C♯4" */
export const keyName = (midi: number, flat = false) =>
  `${(flat ? FLATS : SHARPS)[midi % 12]}${Math.floor(midi / 12) - 1}`;
