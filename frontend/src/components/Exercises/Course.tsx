/**
 * The course (utils/course.ts), a grade at a time: its six units along a path,
 * and under it the steps of the one chosen. Start goes through them in
 * Practice, under CourseBar. Nothing is locked, and whoever plays a piano the
 * app can't hear marks the steps as done by hand.
 */
import { stepState, useCourse } from "../../store/course";
import { useAppStore } from "../../store/useAppStore";
import {
  bestLabel,
  COURSE,
  goalHint,
  goalLabel,
  stepToDo,
  unitToDo,
  type CourseStep,
} from "../../utils/course";
import { DialogButton } from "../Dialog/Dialog";
import { Pill } from "../Library/LibraryView";
import { CheckIcon, StepList, StepRow, StepsHead } from "./StepRow";

/** How far down each unit is on the path, in px */
const DROPS = [30, 14, 34, 16, 32, 18];
/** The path goes through the middle of the circles */
const TO_MIDDLE = 22;
const ROAD_HEIGHT = 84;

/** The dotted line, over a width of 100 a unit: stretched to fit */
const ROAD = DROPS.map((drop, i) => {
  const [x, y] = [i * 100 + 50, drop + TO_MIDDLE];
  return i ? `C${x - 50} ${DROPS[i - 1]! + TO_MIDDLE} ${x - 50} ${y} ${x} ${y}` : `M${x} ${y}`;
}).join("");

export function Course() {
  const course = useCourse();
  const library = useAppStore((s) => s.library);
  const { grade, unit, choose, begin } = course;
  const { label, units } = COURSE[grade]!;
  const states = units.map((u) => u.steps.map((s) => stepState(s, course, library)));
  const counts = states.map((steps) => steps.filter((s) => s.done).length);
  const finished = units.map((u, i) => counts[i] === u.steps.length);
  const here = units[unit]!;
  const gradeDone = finished.every(Boolean);
  const nextGrade = COURSE[grade + 1];
  const nextUnit = unitToDo(finished, unit);

  return (
    <section aria-label={`Course, ${label}`}>
      <div className="course-path">
        <svg
          viewBox={`0 0 ${units.length * 100} ${ROAD_HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d={ROAD}
            fill="none"
            stroke="var(--color-line)"
            strokeWidth="2"
            strokeDasharray="2 7"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {units.map((u, i) => (
          <button
            key={i}
            data-testid="course-unit"
            data-done={finished[i]}
            aria-pressed={i === unit}
            aria-label={`Unit ${i + 1}: ${u.name}, ${counts[i]} of ${u.steps.length} steps done`}
            ref={i === unit ? intoView : undefined}
            onClick={() => choose(grade, i)}
            style={{ paddingTop: DROPS[i] }}
          >
            <span className="course-circle">{finished[i] ? <CheckIcon size={18} /> : i + 1}</span>
            <span style={{ marginTop: 5, fontSize: 14, lineHeight: 1.25 }}>{u.name}</span>
            <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>
              {counts[i]} of {u.steps.length}
            </span>
          </button>
        ))}
      </div>

      <StepsHead
        happy={gradeDone}
        title={gradeDone ? `${label} done` : `Unit ${unit + 1}: ${here.name}`}
        detail={
          gradeDone
            ? nextGrade
              ? `All ${units.length} units`
              : "The whole course, to the last grade"
            : finished[unit]
              ? "Unit done"
              : counts[unit]
                ? `${counts[unit]} of ${here.steps.length} steps done`
                : `${here.steps.length} steps, in any order`
        }
      >
        {gradeDone ? (
          nextGrade && (
            <DialogButton primary onClick={() => choose(grade + 1, 0)}>
              Start {nextGrade.label}
            </DialogButton>
          )
        ) : finished[unit] ? (
          <DialogButton primary onClick={() => choose(grade, nextUnit ?? unit)}>
            Next unit
          </DialogButton>
        ) : (
          <DialogButton
            primary
            onClick={() => void begin(stepToDo(states[unit]!.map((s) => s.done)) ?? 0)}
          >
            {counts[unit] ? "Continue" : "Start"}
          </DialogButton>
        )}
      </StepsHead>

      <StepList>
        {here.steps.map((step, i) => (
          <Step
            key={step.key}
            step={step}
            number={i + 1}
            state={states[unit]![i]!}
            onOpen={() => void begin(i)}
            onTick={() => course.tick(step.key)}
          />
        ))}
      </StepList>
    </section>
  );
}

/** On a phone the path slides sideways, and the chosen one may be past the edge */
const intoView = (el: HTMLElement | null) =>
  el?.scrollIntoView({ block: "nearest", inline: "nearest" });

function Step({
  step,
  number,
  state: { best, passed, done },
  onOpen,
  onTick,
}: {
  step: CourseStep;
  number: number;
  state: ReturnType<typeof stepState>;
  onOpen: () => void;
  onTick: () => void;
}) {
  const tickLabel = passed ? "Passed" : done ? "Mark as not done" : "Mark as done";
  return (
    <StepRow
      testId="course-step"
      mark={number}
      done={done}
      title={step.title}
      detail={step.detail}
      onOpen={onOpen}
      aside={
        <>
          {best !== null && (
            <Pill tone="muted" title={step.round ? "Best round" : "Best Test Mode score"}>
              {bestLabel(step, best)}
            </Pill>
          )}
          {!done && (
            <span
              className="course-goal"
              title={goalHint(step)}
              style={{ fontSize: 12, color: "var(--color-text-muted)", whiteSpace: "nowrap" }}
            >
              {goalLabel(step)}
            </span>
          )}
        </>
      }
      // Passed is passed: disabled, not gone, so the rows keep their shape
      button={
        <button
          onClick={onTick}
          disabled={passed}
          title={tickLabel}
          aria-label={`${tickLabel}: ${step.title}`}
          className="flex items-center justify-center shrink-0 touch-hit hit-icon"
          style={{
            width: 30,
            height: 30,
            borderRadius: 10,
            border: "1.5px solid var(--color-line)",
            background: done ? "var(--color-success-subtle)" : "var(--color-surface-2)",
            color: "var(--color-success-text)",
            cursor: passed ? "default" : "pointer",
          }}
        >
          {done && <CheckIcon />}
        </button>
      }
    />
  );
}
