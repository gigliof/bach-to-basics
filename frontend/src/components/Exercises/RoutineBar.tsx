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
import { StepBar } from "./StepBar";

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
  const step = steps[active]!;
  const over = step.seconds >= step.minutes * 60;
  // Ear training is in Exercises, everything else in Practice. Gone elsewhere,
  // or to another song: the clock waits
  const inEar = activeEar(routine) !== null && appMode === "exercises";
  const away = activeEar(routine) ? !inEar : openId !== step.id && !loading;

  return (
    <StepBar
      label="Today's routine"
      testId="routine-bar"
      inert={appMode !== "practice" && !inEar}
      count={`${active + 1} of ${steps.length}`}
      title={step.title}
      hint={`${step.title}. ${step.detail}`}
      status={over ? "Time's up" : `${timeLeft(step)} left`}
      statusHint="Counts while you practise"
      strong={over}
      spoken={over ? `Time's up for ${step.title}` : ""}
      progress={step.seconds / (step.minutes * 60)}
    >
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
    </StepBar>
  );
}
