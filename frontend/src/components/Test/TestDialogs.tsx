import { Bach } from "../Bach/Bach";
import { actionLines } from "../Bach/actionLines";
import { useMemo, useState } from "react";
import { Buttons, Dialog, DialogButton, Segmented } from "../Dialog/Dialog";
import { usePractiseBars, type PractiseSession } from "../../store/practiseBars";
import { useAppState, useAppStore } from "../../store/useAppStore";
import { nextPiece, useSkipped } from "../../store/nextPiece";
import { activeStep, useCourse } from "../../store/course";
import { stepHands, testLacks } from "../../utils/course";
import { useRoutine } from "../../store/routine";
import { sightFromId } from "../../utils/sightReading";
import type { TestHand } from "../../engine/TestScorer";
import type { BestScore } from "../../utils/bestScores";
import { barsLabel, capital, hardBars } from "../../utils/hardBars";
import { scoreColor } from "../../utils/scoreColor";
import { hasMistakes } from "../../utils/testReview";
import { MemoryDone, MemorySetup } from "./MemoryDialogs";
import { PassesDone } from "./PassesDone";

type HandChoice = "left" | "both" | "right";
const handsFor = (c: HandChoice): TestHand[] => (c === "both" ? ["left", "right"] : [c]);
const choiceFor = (hands: TestHand[]): HandChoice => (hands.length === 2 ? "both" : hands[0]!);

// Remembered for "Try again" and the next time the setup screen opens
let lastChoice: HandChoice = "both";

/** Test Mode's setup and results screens (nothing renders while a run is in progress). */
export function TestDialogs() {
  const testState = useAppStore((s) => s.testState);
  const session = usePractiseBars((s) => s.session);
  const choosing = usePractiseBars((s) => s.choosing);
  if (testState?.phase === "setup") return <TestSetup />;
  if (testState?.phase === "results") return <TestResults />;
  if (choosing) return <MemorySetup />;
  if (session?.done)
    return session.memory ? (
      <MemoryDone session={session} memory={session.memory} />
    ) : (
      <PractiseDone session={session} />
    );
  return null;
}

/** The step of the course being practised, if it's the open piece */
function useCourseStep() {
  const step = activeStep(useCourse());
  const openId = useAppStore((s) => s.document?.id);
  return step?.key === openId ? step : null;
}

/** Opens the sheet with the last Test's mistakes marked on it */
function MistakesButton({ children }: { children: string }) {
  const review = useAppStore((s) => s.testReview);
  const doc = useAppStore((s) => s.document);
  const setReviewOpen = useAppStore((s) => s.setReviewOpen);
  const onSheet = !!doc && review?.docId === doc.id && !!(doc.musicXml || doc.mxlBuffer);
  return (
    <DialogButton
      disabled={!onSheet || !hasMistakes(review.result)}
      onClick={() => setReviewOpen(true)}
    >
      {children}
    </DialogButton>
  );
}

// ── Setup ─────────────────────────────────────────────────────────────────────

function TestSetup() {
  const {
    startTest,
    closeTest,
    midiEnabled,
    midiProblem,
    loopStart,
    loopEnd,
    tempoMultiplier,
    settings,
  } = useAppState(
    "startTest",
    "closeTest",
    "midiEnabled",
    "midiProblem",
    "loopStart",
    "loopEnd",
    "tempoMultiplier",
    "settings"
  );
  const courseStep = useCourseStep();
  // A step of the course says which hands
  const [choice, setChoice] = useState<HandChoice>(() =>
    courseStep ? choiceFor(stepHands(courseStep)) : lastChoice
  );
  const isLoop = loopStart !== null && loopEnd !== null && loopEnd > loopStart;
  const tempoPct = Math.round(tempoMultiplier * 100);
  const lacks =
    courseStep && testLacks(courseStep, { hands: handsFor(choice), tempoPct, whole: !isLoop });

  const start = () => {
    lastChoice = choice;
    startTest(handsFor(choice));
  };

  return (
    <Dialog title="Test" onClose={closeTest}>
      <p style={{ margin: 0, color: "var(--color-text-muted)" }}>
        Play {isLoop ? "the A-B section" : "the piece"} once from the start, without pauses. You get
        a score at the end.
      </p>

      <div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>Hands to test</div>
        <Segmented
          label="Hands to test"
          value={choice}
          onChange={setChoice}
          options={[
            { value: "left", label: "Left" },
            { value: "both", label: "Both" },
            { value: "right", label: "Right" },
          ]}
        />
        <div style={{ marginTop: 6, fontSize: 12, color: "var(--color-text-muted)" }}>
          {choice === "both"
            ? "You play every note."
            : `You play the ${choice} hand; the app plays the other.`}
        </div>
      </div>

      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "var(--color-text-muted)" }}>
        <li>Tempo: {tempoPct}%</li>
        <li>
          {Math.max(1, settings.countInBars)} bar{settings.countInBars > 1 ? "s" : ""} of count-in
        </li>
        <li>Pausing, stopping or seeking cancels the test.</li>
      </ul>

      {lacks && <div style={{ fontSize: 12, color: "var(--color-warning-text)" }}>{lacks}</div>}

      {!midiEnabled && (
        <div style={{ fontSize: 12, color: "var(--color-warning-text)" }}>
          {midiProblem?.kind === "blocked"
            ? "MIDI access is blocked. Allow it in the browser's site settings, or play on the on-screen keys."
            : midiProblem?.kind === "unsupported"
              ? "This browser has no Web MIDI: play on the on-screen keys."
              : "No MIDI keyboard connected. Connect one from the top bar, or play on the on-screen keys."}
        </div>
      )}

      <Buttons>
        <MistakesButton>Last mistakes</MistakesButton>
        <DialogButton onClick={closeTest}>Cancel</DialogButton>
        <DialogButton primary onClick={start} autoFocus>
          Start test
        </DialogButton>
      </Buttons>
    </Dialog>
  );
}

// ── Results ───────────────────────────────────────────────────────────────────

/** From this score Bach smiles: a "Good job" or better */
const PLEASED = 75;

const ACTION_LINES = actionLines();

function verdict(score: number): string {
  if (score >= 90) return "Excellent!";
  if (score >= PLEASED) return "Good job";
  if (score >= 50) return "Getting there";
  return "Keep practising";
}

function TestResults() {
  const testState = useAppStore((s) => s.testState);
  const {
    startTest,
    closeTest,
    openExercise,
    document: doc,
  } = useAppState("startTest", "closeTest", "openExercise", "document");
  const { routine } = useRoutine();
  const courseStep = useCourseStep();
  const review = useAppStore((s) => s.testReview);
  const hardest = useMemo(
    () => (doc && review?.docId === doc.id ? hardBars(review.result, doc)[0] : undefined),
    [doc, review]
  );
  if (testState?.phase !== "results") return null;
  const { result, hands, tempoPct, section, previousBest, isNewBest } = testState;
  // Reading at sight goes on with another piece; in today's routine or the
  // course, the bar says what's next
  const inSteps =
    !!courseStep ||
    (!!routine && routine.active !== null && routine.steps[routine.active]?.id === doc?.id);
  const sight = doc && !inSteps ? sightFromId(doc.id) : null;
  const again = () => startTest(handsFor(choiceFor(hands)));
  const openNext = () => {
    if (!sight) return;
    closeTest();
    void openExercise(
      nextPiece(sight, useAppStore.getState().library, useSkipped.getState().skipped)
    );
  };
  const lacks =
    courseStep && testLacks(courseStep, { hands, tempoPct, whole: section === "piece" });
  const beaten = isNewBest && previousBest !== null;
  const handLabel =
    hands.length === 2 ? "Both hands" : `${hands[0] === "left" ? "Left" : "Right"} hand`;

  return (
    <Dialog title="Test results" onClose={closeTest}>
      {/* Across the whole dialog, behind its title too: a record has its moment */}
      {beaten && (
        <div className="action-lines" aria-hidden="true">
          <svg viewBox="0 0 640 640">
            <path d={ACTION_LINES} fill="var(--color-accent)" opacity="0.4" />
          </svg>
        </div>
      )}
      <div style={{ textAlign: "center" }}>
        {result.score >= PLEASED && (
          <div style={{ display: "flex", justifyContent: "center" }}>
            <Bach size={96} mood="happy" />
          </div>
        )}
        <div
          className={beaten ? "new-best" : undefined}
          style={{
            fontSize: 48,
            fontWeight: 700,
            lineHeight: 1.1,
            color: scoreColor(result.score),
          }}
          aria-label={`Score ${result.score} percent`}
        >
          {result.score}%
        </div>
        <div style={{ fontWeight: 600 }}>{verdict(result.score)}</div>
        <BestLine previousBest={previousBest} isNewBest={isNewBest} tempoPct={tempoPct} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        <Stat label="Correct" value={result.correct} color="var(--color-success-text)" />
        <Stat label="Missed" value={result.missed} color="var(--color-caution-text)" />
        <Stat label="Wrong" value={result.wrong} color="var(--color-danger-text)" />
      </div>

      {hands.length === 2 && (
        <div style={{ fontSize: 12, color: "var(--color-text-muted)", textAlign: "center" }}>
          {(["left", "right"] as const)
            .filter((h) => result.byHand[h].total > 0)
            .map(
              (h) =>
                `${h === "left" ? "Left" : "Right"} hand: ${result.byHand[h].correct}/${result.byHand[h].total} notes`
            )
            .join(" · ")}
        </div>
      )}

      <div style={{ fontSize: 12, color: "var(--color-text-muted)", textAlign: "center" }}>
        {handLabel} · {section === "loop" ? "A-B section" : "Whole piece"} · {tempoPct}% tempo
      </div>

      {lacks && (
        <div style={{ fontSize: 12, color: "var(--color-warning-text)", textAlign: "center" }}>
          {lacks}
        </div>
      )}

      {hardest && !sight && (
        <div style={{ textAlign: "center" }}>
          {capital(barsLabel(hardest.from, hardest.to))}{" "}
          {hardest.from === hardest.to ? "needs" : "need"} the most work.
        </div>
      )}

      {/* (Esc, or a click outside, closes it) */}
      <Buttons>
        <MistakesButton>Show mistakes</MistakesButton>
        <DialogButton primary={!sight && !hardest} onClick={again} autoFocus={!sight && !hardest}>
          Try again
        </DialogButton>
        {sight ? (
          <DialogButton primary onClick={openNext} autoFocus>
            Next piece
          </DialogButton>
        ) : (
          <DialogButton
            primary={!!hardest}
            disabled={!hardest}
            autoFocus={!!hardest}
            testId="practise-bars"
            title="The hardest bars, step by step"
            onClick={() => usePractiseBars.getState().begin()}
          >
            Practise bars
          </DialogButton>
        )}
      </Buttons>
    </Dialog>
  );
}

/** After practising a stretch: how it went, and what to do next */
function PractiseDone({ session }: { session: PractiseSession }) {
  const { begin, end, testAgain } = usePractiseBars.getState();
  const looped = useAppStore((s) => s.loopStart !== null && s.loopEnd !== null);
  const { stretches, index, done } = session;
  const here = stretches[index]!;
  const following = stretches[index + 1];
  const next = following && barsLabel(following.from, following.to);
  return (
    <PassesDone
      title={capital(barsLabel(here.from, here.to))}
      score={done?.score ?? null}
      verdict={`Before: ${here.score}%`}
      note={next ? `Next hardest: ${next}.` : "No other bars to practise."}
      onClose={end}
    >
      <DialogButton primary={!next} autoFocus={!next} onClick={testAgain}>
        {looped ? "Test the loop again" : "Test the piece again"}
      </DialogButton>
      {next && (
        <DialogButton primary autoFocus onClick={() => begin(index + 1)}>
          {`Practise ${next}`}
        </DialogButton>
      )}
    </PassesDone>
  );
}

/** "New best!" / "Your best: 82%" under the score (nothing on a first run). */
function BestLine({
  previousBest,
  isNewBest,
  tempoPct,
}: {
  previousBest: BestScore | null;
  isNewBest: boolean;
  tempoPct: number;
}) {
  if (!previousBest) return null;
  const atTempo = (pct: number) => (pct === tempoPct ? "" : ` at ${pct}% tempo`);
  return (
    <div
      style={{
        marginTop: 4,
        fontSize: 12,
        color: isNewBest ? "var(--color-success-text)" : "var(--color-text-muted)",
        fontWeight: isNewBest ? 600 : 400,
      }}
    >
      {isNewBest
        ? `New best! (previous: ${previousBest.score}%${atTempo(previousBest.tempoPct)})`
        : `Your best: ${previousBest.score}%${atTempo(previousBest.tempoPct)}`}
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div
      style={{
        background: "var(--color-surface-2)",
        border: "1.5px solid var(--color-line)",
        borderRadius: 10,
        padding: "8px 4px",
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 20, fontWeight: 700, color }}>{value}</div>
      <div style={{ fontSize: 11, color: "var(--color-text-muted)" }}>{label}</div>
    </div>
  );
}

// ── Shared pieces ─────────────────────────────────────────────────────────────
