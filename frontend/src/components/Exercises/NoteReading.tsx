/**
 * Note reading: a note on the staff, to find on the piano (yours, or the keys
 * drawn below it). A round has ROUND cards; a wrong key says what it was and
 * lets you try again, a second one shows the right key. The round then says
 * how many you got at the first try, how quickly, and which ones you missed.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import bus from "../../engine/EventBus";
import { setPracticeSubject } from "../../hooks/usePracticeTracker";
import { useAppStore } from "../../store/useAppStore";
import { NOTE_READING_ID } from "../../utils/exerciseId";
import { keyName, pitchLabel } from "../../utils/musicTheory";
import {
  ROUND,
  bestRound,
  missedCards,
  nextCard,
  readingCards,
  roundLabel,
  roundResult,
  saveRound,
  type Answer,
  type ClefChoice,
  type ReadingCard,
} from "../../utils/noteReading";
import { DialogButton } from "../Dialog/Dialog";
import { Keys } from "./Keys";
import { RoundCard, RoundMessage, RoundResults } from "./RoundCard";
import { Staff } from "./Staff";

/** The right note stays this long, with its name, before the next one */
const NEXT_AFTER_MS = 600;

const cardName = ({ pitch }: ReadingCard) => `${pitchLabel(pitch)}${pitch.octave}`;

type Phase = "ready" | "asking" | "right" | "done";

interface Round {
  phase: Phase;
  card: ReadingCard | null;
  answers: Answer[];
  /** Wrong keys played on this card */
  wrong: number[];
  isBest: boolean;
}

const READY: Round = { phase: "ready", card: null, answers: [], wrong: [], isBest: false };

export function NoteReading({
  level,
  clefs,
  onRound,
}: {
  level: number;
  clefs: ClefChoice;
  /** A round is over, with so many right at the first try */
  onRound?: (right: number) => void;
}) {
  const [cards] = useState(() => readingCards(level, clefs));
  const [round, setRound] = useState<Round>(READY);
  // Keys arrive outside React, sometimes several in one go: this is the round now
  const now = useRef<Round>(READY);
  const finished = useRef(onRound);
  useEffect(() => {
    finished.current = onRound;
  });
  const shownAt = useRef(0);
  const timer = useRef(0);
  const update = useCallback((next: Round) => {
    now.current = next;
    setRound(next);
  }, []);

  const start = useCallback(() => {
    window.clearTimeout(timer.current);
    shownAt.current = performance.now();
    update({ ...READY, phase: "asking", card: nextCard(cards, []) });
  }, [cards, update]);

  const play = useCallback(
    (midi: number) => {
      const r = now.current;
      if (r.phase === "ready") return start();
      if (r.phase !== "asking" || !r.card) return;
      const right = midi === r.card.pitch.midi;
      const answers = r.wrong.length
        ? r.answers // the first key is the one that counts
        : [...r.answers, { card: r.card, right, ms: performance.now() - shownAt.current }];
      if (!right) return update({ ...r, answers, wrong: [...r.wrong, midi] });

      update({ ...r, answers, phase: "right" });
      timer.current = window.setTimeout(() => {
        if (answers.length >= ROUND) {
          const result = roundResult(answers);
          const isBest = saveRound(level, clefs, result);
          finished.current?.(result.right);
          return update({ ...READY, phase: "done", answers, isBest });
        }
        shownAt.current = performance.now();
        update({ ...READY, phase: "asking", card: nextCard(cards, answers), answers });
      }, NEXT_AFTER_MS);
    },
    [cards, clefs, level, start, update]
  );

  useEffect(() => {
    // The song must not go on underneath, nor Wait mode take these keys as its own
    const { status, pause } = useAppStore.getState();
    if (status !== "stopped" && status !== "paused") pause();
    setPracticeSubject(NOTE_READING_ID);
    const onNote = ({ midi, audition }: { midi: number; audition?: boolean }) => {
      if (!audition) play(midi);
    };
    bus.on("input:note:on", onNote as never);
    return () => {
      bus.off("input:note:on", onNote as never);
      window.clearTimeout(timer.current);
      setPracticeSubject(null);
    };
  }, [play]);

  const { phase, card, answers, wrong, isBest } = round;
  const best = bestRound(level, clefs);
  const flat = !!card && card.pitch.alter < 0;
  const lastWrong = wrong[wrong.length - 1];
  const hint = phase === "asking" && wrong.length >= 2 && card ? card.pitch.midi : null;
  const message = (() => {
    if (phase === "ready") return "Play the note you see. Press Start, or any key on the piano.";
    if (phase === "right" && card) return cardName(card);
    if (phase !== "asking" || !card || lastWrong === undefined) return "";
    if (hint !== null) return `That was ${keyName(lastWrong, flat)}. This is ${cardName(card)}.`;
    return lastWrong % 12 === card.pitch.midi % 12
      ? "Right note, another octave. Try again."
      : `That was ${keyName(lastWrong, flat)}. Try again.`;
  })();
  const result = roundResult(answers);
  const firstTries = result.right;
  const color =
    phase === "right"
      ? "var(--color-success-text)"
      : wrong.length
        ? "var(--color-danger-text)"
        : "var(--color-text)";

  return (
    <RoundCard
      label="Note reading"
      testId="note-reading"
      progress={
        phase === "asking" || phase === "right"
          ? `Note ${answers.length + (phase === "asking" && !wrong.length ? 1 : 0)} of ${ROUND} · ${firstTries} right`
          : `${ROUND} notes`
      }
      best={best && roundLabel(best)}
      bestTitle="Notes right at the first try, and the usual time to find one"
      actions={
        <>
          {phase === "ready" && (
            <DialogButton primary onClick={start}>
              Start
            </DialogButton>
          )}
          {(phase === "asking" || phase === "right") && (
            <DialogButton
              onClick={() => {
                window.clearTimeout(timer.current);
                update(READY);
              }}
            >
              Stop
            </DialogButton>
          )}
        </>
      }
    >
      {phase === "done" ? (
        <RoundResults
          right={result.right}
          total={result.total}
          detail={result.ms !== null ? `, in about ${(result.ms / 1000).toFixed(1)} s each` : ""}
          isBest={isBest}
          missed={missedCards(answers).map((c) => `${cardName(c)} (${c.clef})`)}
          onAgain={start}
        />
      ) : (
        <>
          <Staff
            clefs={clefs === "both" ? ["treble", "bass"] : [clefs]}
            label={card ? `A note on the ${card.clef} staff` : "An empty staff"}
            notes={card ? [{ ...card, color }] : []}
          />
          <RoundMessage right={phase === "right"}>{message}</RoundMessage>
        </>
      )}
      <Keys notes={cards.map((c) => c.pitch.midi)} hint={hint} />
    </RoundCard>
  );
}
