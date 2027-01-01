/**
 * Over the practice screen, or a round of questions, while a step of the course
 * is open: what it is, what passes it, and on to the next.
 */
import { activeStep, stepState, useCourse } from "../../store/course";
import { useAppStore } from "../../store/useAppStore";
import { bestLabel, COURSE, goalHint, goalLabel, stepToDo } from "../../utils/course";
import { DialogButton } from "../Dialog/Dialog";
import { StepBar } from "./StepBar";

export function CourseBar() {
  const course = useCourse();
  const openId = useAppStore((s) => s.document?.id);
  const loading = useAppStore((s) => s.isLoadingDocument);
  const appMode = useAppStore((s) => s.appMode);
  const library = useAppStore((s) => s.library);
  const { active, next, end } = course;
  const step = activeStep(course);
  if (!active || !step) return null;

  const { steps } = COURSE[active.grade]!.units[active.unit]!;
  const states = steps.map((s) => stepState(s, course, library));
  const { best, done, passed } = states[active.step]!;
  // Rounds are in Exercises, everything else in Practice
  const inRound = !!step.round && appMode === "exercises";
  const away = step.round ? !inRound : openId !== step.key && !loading;
  const goBack = () => {
    course.choose(active.grade, active.unit);
    void course.begin(active.step);
  };

  return (
    <StepBar
      label="Course"
      testId="course-bar"
      inert={appMode !== "practice" && !inRound}
      count={`${active.step + 1} of ${steps.length}`}
      title={step.title}
      hint={`${step.title}. ${step.detail}`}
      status={passed && best !== null ? bestLabel(step, best) : done ? "Done" : goalLabel(step)}
      statusHint={goalHint(step)}
      strong={done}
      spoken={passed ? `${step.title}: passed` : ""}
      progress={states.filter((s) => s.done).length / steps.length}
    >
      <DialogButton onClick={end}>End</DialogButton>
      {away ? (
        <DialogButton primary onClick={goBack}>
          Go back
        </DialogButton>
      ) : (
        <DialogButton primary onClick={() => void next()}>
          {stepToDo(
            states.map((s) => s.done),
            active.step + 1
          ) === null
            ? "Finish"
            : "Next"}
        </DialogButton>
      )}
    </StepBar>
  );
}
