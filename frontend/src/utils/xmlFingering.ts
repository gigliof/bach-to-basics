import type { NoteEvent, Finger } from "@bach-to-basics/shared";
import { applyFingeringMarks, type FingeringMark } from "./fingeringMarks";

const STEP_TO_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

function xmlStepToMidi(step: string, octave: number, alter: number): number {
  return (octave + 1) * 12 + (STEP_TO_SEMITONE[step] ?? 0) + Math.round(alter);
}

/**
 * Parse the fingering written in a MusicXML score and splice it into the existing NoteEvent array.
 *
 * Strategy: piano scores from music21 typically have ONE <part> with two
 * <staff> elements (staff 1 = treble = right, staff 2 = bass = left). We
 * bucket fingerings by per-note <staff>; for parts with no staff info we
 * fall back to the part's average MIDI pitch (≥60 → right). Then we match
 * by position index within each hand group: the i-th XML right-hand note
 * → the i-th NoteEvent whose `hand === "right"`.
 *
 * Pianoplayer encodes "anchored" fingers as circled glyphs (①-⑤); we
 * normalize those to plain digits.
 */
const CIRCLED_FINGER_TO_DIGIT: Record<string, string> = {
  "①": "1",
  "②": "2",
  "③": "3",
  "④": "4",
  "⑤": "5",
};

export function applyFingeringFromXml(notes: NoteEvent[], annotatedXml: string): NoteEvent[] {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(annotatedXml, "application/xml");

  // Collect one mark per sounding note, in document order
  const marks: FingeringMark[] = [];

  const parts = Array.from(xmlDoc.querySelectorAll("part"));
  for (const part of parts) {
    const noteEls = Array.from(part.querySelectorAll("note"));

    // First pass: do these notes carry <staff> info? (typical for piano grand-staff)
    let hasStaff = false;
    let pitchSum = 0,
      pitchCount = 0;
    for (const el of noteEls) {
      if (el.querySelector("rest")) continue;
      if (el.querySelector("staff")) hasStaff = true;
      const step = el.querySelector("pitch > step")?.textContent ?? "";
      const octave = Number(el.querySelector("pitch > octave")?.textContent ?? 0);
      const alter = Number(el.querySelector("pitch > alter")?.textContent ?? 0);
      if (step) {
        pitchSum += xmlStepToMidi(step, octave, alter);
        pitchCount++;
      }
    }
    const fallbackHand: "left" | "right" =
      (pitchCount > 0 ? pitchSum / pitchCount : 60) >= 60 ? "right" : "left";

    // Second pass: bucket fingerings into the correct hand
    for (const el of noteEls) {
      if (el.querySelector("rest")) continue;
      // A tied continuation (e.g. a note crossing a barline) is a separate XML
      // note but the SAME note in MIDI - counting it would shift every later finger.
      if (el.querySelector('tie[type="stop"]')) continue;
      const step = el.querySelector("pitch > step")?.textContent ?? "";
      if (!step) continue; // unpitched
      const midi = xmlStepToMidi(
        step,
        Number(el.querySelector("pitch > octave")?.textContent ?? 0),
        Number(el.querySelector("pitch > alter")?.textContent ?? 0)
      );

      // Determine hand: prefer <staff> (1 = right/treble, 2 = left/bass), else fallback
      let handKey: "left" | "right" = fallbackHand;
      if (hasStaff) {
        const staff = Number(el.querySelector("staff")?.textContent ?? 1);
        handKey = staff === 2 ? "left" : "right";
      }

      const fingeringEl =
        el.querySelector("notations technical fingering") ??
        el.querySelector("notations fingering");
      const raw = fingeringEl?.textContent?.trim() ?? "";
      const normalized = CIRCLED_FINGER_TO_DIGIT[raw] ?? raw;
      const finger: Finger | null = /^[1-5]$/.test(normalized)
        ? (Number(normalized) as Finger)
        : null;
      marks.push({ hand: handKey, midi, finger });
    }
  }

  return applyFingeringMarks(notes, marks);
}
