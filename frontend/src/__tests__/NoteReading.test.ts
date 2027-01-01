import { describe, expect, it } from "vitest";
import {
  isBetterRound,
  missedCards,
  nextCard,
  readingCards,
  roundLabel,
  roundResult,
  type Answer,
} from "../utils/noteReading";

const answer = (card: Answer["card"], right = true, ms = 1000): Answer => ({ card, right, ms });

describe("note reading cards", () => {
  it("start with five notes a clef and add sharps and flats from Grade 3", () => {
    const names = (level: number, clef: "treble" | "bass") =>
      readingCards(level, clef).map((c) => c.pitch.step + c.pitch.octave);
    expect(names(0, "treble")).toEqual(["C4", "D4", "E4", "F4", "G4"]);
    expect(names(0, "bass")).toEqual(["C3", "D3", "E3", "F3", "G3"]);
    expect(readingCards(2, "both").every((c) => c.pitch.alter === 0)).toBe(true);
    const black = readingCards(3, "treble").filter((c) => c.pitch.midi === 61);
    expect(black.map((c) => [c.pitch.step, c.pitch.alter])).toEqual([
      ["C", 1],
      ["D", -1],
    ]);
  });

  it("never ask for the same key twice running, and show them all before repeating", () => {
    const cards = readingCards(0, "treble");
    const answers: Answer[] = [];
    for (let i = 0; i < 200; i++) {
      const card = nextCard(cards, answers);
      expect(card.pitch.midi).not.toBe(answers.at(-1)?.card.pitch.midi);
      answers.push(answer(card));
    }
    expect(new Set(answers.slice(0, 5).map((a) => a.card.pitch.midi)).size).toBe(5);
  });

  it("bring a missed note back three cards later", () => {
    const cards = readingCards(1, "treble");
    const [a, b, c, d] = cards;
    expect(nextCard(cards, [answer(a!, false), answer(b!), answer(c!)])).not.toBe(a);
    expect(nextCard(cards, [answer(a!, false), answer(b!), answer(c!), answer(d!)])).toBe(a);
  });

  it("score the first tries", () => {
    const [a, b, c] = readingCards(0, "treble");
    const answers = [
      answer(a!, true, 900),
      answer(b!, false, 5000),
      answer(c!, true, 1400),
      answer(b!, false),
    ];
    expect(roundResult(answers)).toEqual({ right: 2, total: 4, ms: 900 });
    expect(roundLabel(roundResult(answers))).toBe("2/4 · 0.9 s");
    expect(missedCards(answers)).toEqual([b]);
    expect(
      isBetterRound({ right: 18, total: 20, ms: 900 }, { right: 18, total: 20, ms: 1000 })
    ).toBe(true);
    expect(
      isBetterRound({ right: 17, total: 20, ms: 500 }, { right: 18, total: 20, ms: 1000 })
    ).toBe(false);
  });
});
