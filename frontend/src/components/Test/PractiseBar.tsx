/** Over the practice screen while bars are practised step by step, or learnt by heart: how it goes. */
import { usePractiseBars } from "../../store/practiseBars";
import { useAppStore } from "../../store/useAppStore";
import { CLEAN_PASSES, CLEAN_SCORE, passesStatus } from "../../utils/hardBars";
import { memoryStatus } from "../../utils/memory";
import { DialogButton } from "../Dialog/Dialog";
import { StepBar } from "../Exercises/StepBar";

export function PractiseBar() {
  const { session, next, end } = usePractiseBars();
  const appMode = useAppStore((s) => s.appMode);
  if (!session || session.done) return null;
  const { steps, step, passes, memory } = session;
  const { title, wait } = steps[step]!;
  const status = memory ? memoryStatus(passes, memory) : passesStatus(passes, wait);
  return (
    <StepBar
      label={memory ? "Play from memory" : "Practise the hardest bars"}
      testId="practise-bar"
      inert={appMode !== "practice"}
      count={`${step + 1} of ${steps.length}`}
      title={title}
      hint={title}
      status={status}
      statusHint={`${CLEAN_PASSES} passes at ${CLEAN_SCORE}% or more move on by themselves`}
      strong={passes.clean > 0}
      spoken={passes.last ? status : title}
      progress={(step + passes.clean / CLEAN_PASSES) / steps.length}
    >
      <DialogButton testId="practise-end" onClick={end}>
        End
      </DialogButton>
      <DialogButton testId="practise-next" primary onClick={next}>
        {step + 1 === steps.length ? "Finish" : "Next"}
      </DialogButton>
    </StepBar>
  );
}
