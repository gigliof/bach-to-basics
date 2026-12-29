/**
 * Today's routine: a short session planned from what you've practised
 * (utils/routine.ts). Start goes through it step by step in Practice, under
 * RoutineBar; the same list, with what's been done, is where it ends.
 */
import { Bach } from "../Bach/Bach";
import { useEffect, useState } from "react";
import { flushPracticeLog } from "../../hooks/usePracticeTracker";
import {
  currentStreak,
  dayKey,
  dayTotal,
  formatPracticeTime,
  loadPracticeLog,
} from "../../store/practiceLog";
import { importedSongs } from "../../store/library";
import { useRoutine } from "../../store/routine";
import { useAppStore } from "../../store/useAppStore";
import { bestForSong } from "../../utils/bestScores";
import { allDone, stepAfter, type RoutineHands, type RoutineStep } from "../../utils/routine";
import { DialogButton } from "../Dialog/Dialog";
import { Pill } from "../Library/LibraryView";

export function Today({ level, hands }: { level: number; hands: RoutineHands }) {
  const { routine, prepare, swap, begin, renew } = useRoutine();
  const library = useAppStore((s) => s.library);
  const refreshLibrary = useAppStore((s) => s.refreshLibrary);
  const [ready, setReady] = useState(false);
  const songs = importedSongs(library)
    .map((e) => e.id)
    .join();

  // Planned once the library has been read, and again for another grade or
  // hands, or when a song is added or deleted
  useEffect(() => {
    let gone = false;
    flushPracticeLog(); // what was just counted is in, too
    void refreshLibrary().then(() => {
      if (gone) return;
      prepare({ level, hands });
      setReady(true);
    });
    return () => {
      gone = true;
    };
  }, [level, hands, songs, prepare, refreshLibrary]);

  if (!ready || !routine) return null;
  const { steps } = routine;
  const done = allDone(routine);
  const started = steps.some((s) => s.seconds > 0);
  const log = loadPracticeLog();
  const now = new Date();
  const streak = currentStreak(log, now);
  const practised = dayTotal(log, dayKey(now));
  const facts = [
    practised > 0 && `${formatPracticeTime(practised)} today`,
    streak > 1 && `${streak} days in a row`,
  ].filter(Boolean);

  return (
    <section aria-label="Today's practice">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 8,
        }}
      >
        {done && <Bach size={44} mood="happy" />}
        <div style={{ flex: 1 }}>
          <h2 className="title-hand" style={{ fontSize: 22 }}>
            {done ? "Done for today" : "Today's practice"}
          </h2>
          <p style={{ minHeight: 17, fontSize: 11, color: "var(--color-text-muted)" }}>
            {facts.join(" · ") || "Made from what you've been playing"}
          </p>
        </div>
        {done ? (
          <DialogButton
            onClick={() => {
              flushPracticeLog();
              renew();
            }}
          >
            Another session
          </DialogButton>
        ) : (
          <DialogButton primary onClick={() => void begin(stepAfter(routine, -1) ?? 0)}>
            {started ? "Continue" : "Start"}
          </DialogButton>
        )}
      </div>

      <ol
        aria-label="Steps"
        style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}
      >
        {steps.map((step, i) => (
          <Step
            key={step.slot}
            step={step}
            number={i + 1}
            best={bestToday(step, library)}
            onOpen={() => void begin(i)}
            onSwap={() => swap(i)}
          />
        ))}
      </ol>
    </section>
  );
}

/** The best Test Mode score, if it was made today */
function bestToday(
  step: RoutineStep,
  library: { id: string; fingerprint: string }[]
): number | null {
  const entry = library.find((e) => e.id === step.id);
  const best = entry && bestForSong(entry.fingerprint);
  return best && dayKey(new Date(best.date)) === dayKey(new Date()) ? best.score : null;
}

function Step({
  step,
  number,
  best,
  onOpen,
  onSwap,
}: {
  step: RoutineStep;
  number: number;
  best: number | null;
  onOpen: () => void;
  onSwap: () => void;
}) {
  const [hover, setHover] = useState(false);
  return (
    <li
      data-testid="routine-step"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "flex",
        alignItems: "center",
        paddingRight: 10,
        background: "var(--color-surface)",
        border: `1.5px solid ${hover ? "var(--color-accent)" : "var(--color-line)"}`,
        borderRadius: 12,
        boxShadow: hover
          ? "0 4px 16px color-mix(in srgb, var(--color-accent) 12%, transparent)"
          : "none",
        transition: "border-color 0.12s, box-shadow 0.12s",
      }}
    >
      <button
        onClick={onOpen}
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "12px 10px 12px 14px",
          border: "none",
          borderRadius: 12,
          background: "transparent",
          fontFamily: "inherit",
          textAlign: "left",
          cursor: "pointer",
        }}
      >
        <span
          style={{
            width: 26,
            height: 26,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 10,
            fontSize: 12,
            fontWeight: 600,
            background: step.done ? "var(--color-success-subtle)" : "var(--color-accent-subtle)",
            color: step.done ? "var(--color-success-text)" : "var(--color-accent-text)",
          }}
        >
          {step.done ? <CheckIcon /> : number}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span
            className="title-hand"
            style={{
              display: "block",
              fontSize: 18,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {step.title}
          </span>
          <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>{step.detail}</span>
        </span>
        {best !== null && (
          <Pill tone="muted" title="Best Test Mode score, made today">
            Best {best}%
          </Pill>
        )}
        <span
          style={{
            fontSize: 12,
            color: "var(--color-text-muted)",
            whiteSpace: "nowrap",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {step.seconds > 0 && <span className="sr-only">Practised </span>}
          {step.seconds > 0 ? formatPracticeTime(step.seconds) : `${step.minutes} min`}
        </span>
      </button>
      {/* Started steps stay: disabled, not gone, so the row keeps its shape */}
      <button
        onClick={onSwap}
        disabled={step.seconds > 0}
        title="Something else"
        aria-label={`Something else instead of ${step.title}`}
        className="flex items-center justify-center shrink-0 touch-hit hit-icon"
        style={{
          width: 30,
          height: 30,
          borderRadius: 10,
          border: "1.5px solid var(--color-line)",
          background: "var(--color-surface-2)",
          color: "var(--color-text-muted)",
          opacity: step.seconds > 0 ? 0.4 : 1,
          cursor: step.seconds > 0 ? "default" : "pointer",
        }}
      >
        <SwapIcon />
      </button>
    </li>
  );
}

const CheckIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" role="img" aria-label="Done">
    <path
      d="M3 8.5l3.2 3.2L13 5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const SwapIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M13 7a5 5 0 0 0-9-2.2L2.5 6.5M2.5 3v3.5H6M3 9a5 5 0 0 0 9 2.2l1.5-1.7M13.5 13V9.5H10"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
