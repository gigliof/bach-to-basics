/**
 * Ear training: the app plays an interval, a chord, a tune or a rhythm, and
 * you play it back on the piano (yours, or the keys drawn below). Pitches
 * start from a given note; a rhythm is played on any key. What counts is the
 * first try; after a second miss the keys, or the written rhythm, help.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import bus from "../../engine/EventBus";
import { syncEngine } from "../../engine/SyncEngine";
import { setPracticeSubject } from "../../hooks/usePracticeTracker";
import { useAppStore } from "../../store/useAppStore";
import {
  EAR_BPM,
  EAR_ROUND,
  bestEarRound,
  earKeys,
  judgeTaps,
  nextQuestion,
  onsets,
  saveEarRound,
  tapMessage,
  type EarKind,
  type EarQuestion,
  type Tap,
} from "../../utils/earTraining";
import { earTrainingId } from "../../utils/exerciseId";
import { keyName, pitchLabel, type Pitch } from "../../utils/musicTheory";
import { DialogButton } from "../Dialog/Dialog";
import { Keys } from "./Keys";
import { RhythmStaff } from "./RhythmStaff";
import { RoundCard, RoundMessage, RoundResults } from "./RoundCard";
import { Staff, type StaffNote } from "./Staff";
import { NOTE_X, STAFF_WIDTH } from "./staffStyle";

const BEAT = 60 / EAR_BPM;
/** The right answer stays this long, with its name, before the next question */
const NEXT_AFTER_MS = 1400;
/** Wait this long for the rest of a chord, or for notes too many in a rhythm */
const SETTLE_MS = 180;
/** A rhythm missed this often has been written out twice: on to the next */
const RHYTHM_TRIES = 3;
/** What a rhythm is heard on */
const RHYTHM_KEY = 67;

const KINDS: Record<EarKind, { one: string; many: string; ready: string }> = {
  intervals: { one: "Interval", many: "intervals", ready: "Find the second of two notes." },
  chords: { one: "Chord", many: "chords", ready: "Play back the chord you hear." },
  melodies: { one: "Melody", many: "melodies", ready: "Play back the melody you hear." },
  rhythms: { one: "Rhythm", many: "rhythms", ready: "Play back the rhythm on any key." },
};

const pitchName = (p: Pitch) => `${pitchLabel(p)}${p.octave}`;

interface Answer {
  id: string;
  name: string;
  right: boolean;
}

interface Round {
  phase: "ready" | "listening" | "asking" | "right" | "done";
  question: EarQuestion | null;
  answers: Answer[];
  misses: number;
  /** The next note to find; the first is given */
  at: number;
  /** Notes found so far, that stay on the staff */
  found: number;
  /** A chord's keys, as they come */
  chosen: number[];
  taps: Tap[];
  /** How the last try was */
  verdict: string;
  isBest: boolean;
}

const READY: Round = {
  phase: "ready",
  question: null,
  answers: [],
  misses: 0,
  at: 1,
  found: 1,
  chosen: [],
  taps: [],
  verdict: "",
  isBest: false,
};

export function EarTraining({
  kind,
  level,
  onRound,
}: {
  kind: EarKind;
  level: number;
  /** A round is over, with so many right at the first try */
  onRound?: (right: number) => void;
}) {
  const [round, setRound] = useState<Round>(READY);
  // Keys arrive outside React, sometimes several in one go: this is the round now
  const now = useRef<Round>(READY);
  const finished = useRef(onRound);
  useEffect(() => {
    finished.current = onRound;
  });
  const timer = useRef(0);
  /** When the notes of a rhythm were played, in ms */
  const times = useRef<number[]>([]);
  const update = useCallback((next: Round) => {
    now.current = next;
    setRound(next);
  }, []);

  /** Plays the question; the answer can start with its last note */
  const listen = useCallback(
    async (r: Round) => {
      const q = r.question;
      if (!q) return;
      window.clearTimeout(timer.current);
      times.current = [];
      const asking: Round = { ...r, phase: "asking", at: 1, chosen: [] };
      update({ ...asking, phase: "listening" });
      const { notes, clicks, last } = phraseOf(q);
      try {
        if (!(await syncEngine.playPhrase(notes, clicks))) return;
      } catch {
        return update({ ...READY, verdict: "The piano sound couldn't be loaded. Try again." });
      }
      timer.current = window.setTimeout(() => update(asking), last * 1000);
    },
    [update]
  );

  const ask = useCallback(
    (answers: Answer[]) => {
      const question = nextQuestion(
        kind,
        level,
        answers.map((a) => a.id)
      );
      void listen({ ...READY, question, answers });
    },
    [kind, level, listen]
  );
  const start = useCallback(() => ask([]), [ask]);

  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    syncEngine.stopPhrase();
    update(READY);
  }, [update]);

  /** The question is over: found, or a rhythm given up */
  const finish = useCallback(
    (r: Round, found: boolean) => {
      const { id, name } = r.question!;
      const answers = [...r.answers, { id, name, right: found && r.misses === 0 }];
      update({ ...r, phase: found ? "right" : "listening", answers });
      timer.current = window.setTimeout(
        () => {
          if (answers.length < EAR_ROUND) return ask(answers);
          const right = answers.filter((a) => a.right).length;
          const isBest = saveEarRound(kind, level, right);
          finished.current?.(right);
          update({ ...READY, phase: "done", answers, isBest });
        },
        found ? NEXT_AFTER_MS : 2 * NEXT_AFTER_MS
      );
    },
    [ask, kind, level, update]
  );

  const judgeChord = useCallback(() => {
    const r = now.current;
    const pitches = r.question!.pitches;
    const wrong = r.chosen.filter((m) => !pitches.some((p) => p.midi === m));
    if (!wrong.length && r.chosen.length === pitches.length)
      return finish({ ...r, found: pitches.length }, true);
    const names = wrong.sort((a, b) => a - b).map((m) => keyName(m));
    update({
      ...r,
      misses: r.misses + 1,
      chosen: [],
      verdict: `${names.join(" and ")} ${names.length === 1 ? "isn't" : "aren't"} in it.`,
    });
  }, [finish, update]);

  const judgeRhythm = useCallback(() => {
    const r = now.current;
    const result = judgeTaps(r.question!.rhythm!, times.current);
    times.current = [];
    const next = { ...r, taps: result.taps, verdict: tapMessage(result) };
    if (result.right) return finish(next, true);
    const misses = r.misses + 1;
    if (misses >= RHYTHM_TRIES) finish({ ...next, misses }, false);
    else update({ ...next, misses });
  }, [finish, update]);

  const play = useCallback(
    (midi: number) => {
      const r = now.current;
      if (r.phase === "ready") return start();
      const q = r.question;
      if (r.phase !== "asking" || !q) return;

      if (q.rhythm) {
        window.clearTimeout(timer.current);
        times.current.push(performance.now());
        if (r.taps.length) update({ ...r, taps: [], verdict: "" });
        const starts = onsets(q.rhythm);
        const longest = Math.max(...starts.slice(1).map((t, i) => t - starts[i]!));
        const complete = times.current.length >= starts.length;
        timer.current = window.setTimeout(
          judgeRhythm,
          complete ? 2 * SETTLE_MS : (longest + 1) * BEAT * 1000
        );
        return;
      }

      if (q.chord) {
        // A key played again starts the chord again
        const chosen = r.chosen.includes(midi) ? [midi] : [...r.chosen, midi];
        update({ ...r, chosen });
        window.clearTimeout(timer.current);
        if (chosen.length >= q.pitches.length)
          timer.current = window.setTimeout(judgeChord, SETTLE_MS);
        return;
      }

      if (midi === q.pitches[r.at]!.midi) {
        const at = r.at + 1;
        const next = { ...r, at, found: Math.max(r.found, at) };
        return at === q.pitches.length ? finish(next, true) : update(next);
      }
      // The given note may be played too
      if (r.at === 1 && midi === q.pitches[0]!.midi) return;
      const wanted = q.pitches[r.at]!;
      update({
        ...r,
        at: 1,
        misses: r.misses + 1,
        verdict:
          midi % 12 === wanted.midi % 12
            ? "Right note, another octave."
            : `That was ${keyName(
                midi,
                q.pitches.some((p) => p.alter < 0)
              )}.`,
      });
    },
    [finish, judgeChord, judgeRhythm, start, update]
  );

  useEffect(() => {
    // The song must not go on underneath, nor Wait mode take these keys as its own
    const { status, pause } = useAppStore.getState();
    if (status !== "stopped" && status !== "paused") pause();
    setPracticeSubject(earTrainingId(kind));
    const onNote = ({ midi, audition }: { midi: number; audition?: boolean }) => {
      if (!audition) play(midi);
    };
    bus.on("input:note:on", onNote as never);
    return () => {
      bus.off("input:note:on", onNote as never);
      window.clearTimeout(timer.current);
      syncEngine.stopPhrase();
      setPracticeSubject(null);
    };
  }, [kind, play]);

  const { phase, question, answers, misses, at, chosen, taps, isBest } = round;
  const words = KINDS[kind];
  const best = bestEarRound(kind, level);
  const right = answers.filter((a) => a.right).length;
  const going = phase !== "ready" && phase !== "done";
  // The question just answered is in `answers` already
  const over = answers[answers.length - 1]?.id === question?.id;
  const first = question?.pitches[0];
  const hint = (() => {
    if (!question || phase !== "asking" || !first) return null;
    if (question.chord)
      return misses < 2
        ? first.midi
        : (question.pitches.find((p) => !chosen.includes(p.midi))?.midi ?? null);
    return misses < 2 ? (at === 1 ? first.midi : null) : question.pitches[at]!.midi;
  })();

  return (
    <RoundCard
      label="Ear training"
      testId="ear-training"
      progress={
        going
          ? `${words.one} ${answers.length + (over ? 0 : 1)} of ${EAR_ROUND} · ${right} right`
          : `${EAR_ROUND} ${words.many}`
      }
      best={best === null ? null : `${best}/${EAR_ROUND}`}
      bestTitle="Right at the first try"
      actions={
        <>
          {phase === "ready" && (
            <DialogButton primary onClick={start}>
              Start
            </DialogButton>
          )}
          {going && (
            <>
              <DialogButton
                onClick={() => {
                  if (!over) void listen(now.current);
                }}
              >
                Listen again
              </DialogButton>
              <DialogButton onClick={stop}>Stop</DialogButton>
            </>
          )}
        </>
      }
    >
      {phase === "done" ? (
        <RoundResults
          right={right}
          total={answers.length}
          isBest={isBest}
          missed={
            kind === "intervals" || kind === "chords"
              ? [...new Set(answers.filter((a) => !a.right).map((a) => a.name))]
              : []
          }
          onAgain={start}
        />
      ) : (
        <>
          {kind === "rhythms" ? (
            <RhythmStaff
              rhythm={question?.rhythm ?? null}
              shown={phase === "right" || misses > 0}
              taps={taps}
            />
          ) : (
            <PitchStaff round={round} />
          )}
          <RoundMessage right={phase === "right"}>{messageFor(round, words.ready)}</RoundMessage>
        </>
      )}
      <Keys notes={earKeys(kind, level)} hint={hint} chosen={chosen} />
    </RoundCard>
  );
}

/** What to play, in seconds, and when its last note starts */
function phraseOf(q: EarQuestion) {
  if (q.rhythm) {
    const { beats, beatsPerBar } = q.rhythm;
    // A bar of clicks first, that go on under the notes
    const total = beatsPerBar * (q.rhythm.bars + 1);
    const notes = beats
      .filter((b) => !b.rest)
      .map((b) => ({
        midi: RHYTHM_KEY,
        at: (beatsPerBar + b.at) * BEAT,
        duration: b.length * BEAT * 0.9,
      }));
    return {
      notes,
      clicks: Array.from({ length: total }, (_, i) => i * BEAT),
      last: notes[notes.length - 1]!.at + 0.2,
    };
  }
  const gap = q.together ? 0 : BEAT;
  const length = q.together ? 2 * BEAT : BEAT;
  const notes = q.pitches.map((p, i) => ({ midi: p.midi, at: i * gap, duration: length }));
  return { notes, clicks: [], last: (q.pitches.length - 1) * gap };
}

function messageFor({ phase, question: q, misses, verdict }: Round, ready: string): string {
  if (phase === "ready" || !q) return verdict || `${ready} Press Start, or any key on the piano.`;
  if (q.rhythm) {
    if (phase === "right") return `${verdict}.`;
    if (misses >= RHYTHM_TRIES) return `${verdict} On to the next one.`;
    if (phase === "listening") return `${q.rhythm.beatsPerBar} clicks, then the rhythm.`;
    return verdict ? `${verdict} Try again.` : "Your turn, on any key.";
  }
  if (phase === "right") {
    const names = q.pitches.map(pitchName);
    return q.chord || names.length > 2
      ? `${q.name}: ${names.join(" ")}`
      : `${q.name}: ${names.join(" to ")}`;
  }
  if (phase === "listening") return "Listen";
  const first = pitchName(q.pitches[0]!);
  if (q.chord)
    return verdict
      ? `${verdict} ${misses < 2 ? "Try again" : "Follow the lit keys"}.`
      : `The lowest note is ${first}. Play the whole chord.`;
  if (verdict)
    return q.pitches.length === 2 && misses >= 2
      ? `${verdict} This is ${pitchName(q.pitches[1]!)}.`
      : `${verdict} ${misses < 2 ? "Try again" : "Follow the lit keys"}${q.pitches.length > 2 ? ", from the start" : ""}.`;
  return q.pitches.length === 2
    ? `This is ${first}. Play the other note.`
    : `It starts on ${first}. Play it back.`;
}

/** The given note, those found, and question marks for the rest */
function PitchStaff({ round: { question, phase, found, misses } }: { round: Round }) {
  const pitches = question?.pitches ?? [];
  const right = phase === "right";
  const color = right
    ? "var(--color-success-text)"
    : misses > 0
      ? "var(--color-danger-text)"
      : "var(--color-accent-text)";
  const chord = !!question?.chord;
  // One after the other they start nearer the clef; a chord is one above the other
  const gap = 46;
  const firstX = chord ? NOTE_X : pitches.length > 2 ? 86 : 110;
  const width = chord ? STAFF_WIDTH : Math.max(STAFF_WIDTH, firstX + pitches.length * gap);
  const notes = (chord && !right ? pitches.slice(0, 1) : pitches).map((pitch, i): StaffNote => {
    const known = i < found || right;
    return {
      clef: "treble",
      pitch: known ? pitch : null,
      color: right ? color : known ? "var(--color-text)" : color,
      x: chord ? firstX : firstX + i * (pitches.length > 2 ? gap : 80),
      accidentalShift: chord && i % 2 === 1 ? 14 : 0,
    };
  });
  if (chord && !right) notes.push({ clef: "treble", pitch: null, color, x: firstX + 40 });
  return (
    <Staff
      clefs={["treble"]}
      width={width}
      label={
        pitches.length
          ? `A staff, ${notes.filter((n) => n.pitch).length} of ${pitches.length} notes shown`
          : "An empty staff"
      }
      notes={notes}
    />
  );
}
