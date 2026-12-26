/**
 * Over the practice screen, or ear training, while a step of today's routine is
 * open: what it is, the time left, and on to the next. The clock runs while you practise, by
 * the same rule as Stats. When it runs out nothing stops: it only says so.
 */
import { useEffect } from "react";
import { dayKey } from "../../store/practiceLog";
import { useRoutine } from "../../store/routine";
import { useAppStore } from "../../store/useAppStore";
import { activeEar, stepAfter, timeLeft } from "../../utils/routine";
import { DialogButton } from "../Dialog/Dialog";
import { ROUTINE_BAR_HEIGHT } from "./routineBarHeight";

export function RoutineBar() {
  const { routine, begin, next, end } = useRoutine();
  const openId = useAppStore((s) => s.document?.id);
  const loading = useAppStore((s) => s.isLoadingDocument);
  const appMode = useAppStore((s) => s.appMode);
  const going = routine !== null && routine.active !== null;

  // Left open since another day: that session is over
  useEffect(() => {
    if (!going) return;
    const onBack = () => {
      const r = useRoutine.getState().routine;
      if (document.visibilityState === "visible" && r && r.day !== dayKey(new Date()))
        useRoutine.setState({ routine: { ...r, active: null } });
    };
    document.addEventListener("visibilitychange", onBack);
    return () => document.removeEventListener("visibilitychange", onBack);
  }, [going]);

  if (!routine || routine.active === null) return null;
  const { steps, active } = routine;
  const step = steps[active];
  const over = step.seconds >= step.minutes * 60;
  // Ear training is in Exercises, everything else in Practice. Gone elsewhere,
  // or to another song: the clock waits
  const inEar = activeEar(routine) !== null && appMode === "exercises";
  const away = activeEar(routine) ? !inEar : openId !== step.id && !loading;

  return (
    <section
      aria-label="Today's routine"
      data-testid="routine-bar"
      inert={appMode !== "practice" && !inEar}
      className="flex-shrink-0"
      style={{ height: ROUTINE_BAR_HEIGHT, background: "var(--color-surface)" }}
    >
      <div
        style={{ display: "flex", alignItems: "center", gap: 10, height: 44, padding: "0 10px" }}
      >
        <span style={{ fontSize: 11, color: "var(--color-text-muted)", whiteSpace: "nowrap" }}>
          {active + 1} of {steps.length}
        </span>
        <span
          title={`${step.title}. ${step.detail}`}
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 13,
            fontWeight: 600,
            color: "var(--color-text)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {step.title}
        </span>
        <span
          title="Counts while you practise"
          style={{
            fontSize: 12,
            fontWeight: over ? 600 : 400,
            color: over ? "var(--color-accent-text)" : "var(--color-text-muted)",
            whiteSpace: "nowrap",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {over ? "Time's up" : `${timeLeft(step)} left`}
        </span>
        <span className="sr-only" aria-live="polite">
          {over ? `Time's up for ${step.title}` : ""}
        </span>
        <DialogButton onClick={end}>End</DialogButton>
        {away ? (
          <DialogButton primary onClick={() => void begin(active)}>
            Go back
          </DialogButton>
        ) : (
          <DialogButton primary onClick={() => void next()}>
            {stepAfter(routine, active) === null ? "Finish" : "Next"}
          </DialogButton>
        )}
      </div>
      <div aria-hidden="true" style={{ height: 2, background: "var(--color-border)" }}>
        <div
          style={{
            height: "100%",
            width: `${Math.min(100, (step.seconds / (step.minutes * 60)) * 100)}%`,
            background: "var(--color-accent)",
          }}
        />
      </div>
    </section>
  );
}
