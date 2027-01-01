/** Over the practice screen while a take is listened to: what to hear, and what to do with it. */
import { useSmallWindow } from "../../hooks/usePhone";
import { useTakes, type Hear } from "../../store/takes";
import { useAppStore } from "../../store/useAppStore";
import { howTaken, takeDate, takeToCompare } from "../../utils/takes";
import { DialogButton, Segmented } from "../Dialog/Dialog";
import { StepBar } from "../Exercises/StepBar";

const HEAR: { value: Hear; label: string; title: string }[] = [
  { value: "you", label: "You", title: "Hear what you played" },
  { value: "song", label: "Song", title: "Hear the song as it's written" },
  { value: "both", label: "Both", title: "Hear both together" },
];

export function TakeBar() {
  const { listening, last, kept, setHear, setComparing, keep, close } = useTakes();
  const small = useSmallWindow(); // (only the score fits there)
  const appMode = useAppStore((s) => s.appMode);
  const progress = useAppStore((s) => {
    if (!listening) return 0;
    const { from, to } = listening.take;
    return (
      Math.round((Math.max(0, s.currentSeconds - from) / Math.max(0.1, to - from)) * 200) / 200
    );
  });
  if (!listening) return null;
  const { take, hear } = listening;
  const isLast = take.id === last?.id;
  const name = isLast ? "Just now" : takeDate(take.at);
  const other = takeToCompare(take, last ? [...kept, last] : kept);
  return (
    <StepBar
      label="Your take"
      testId="take-bar"
      inert={appMode !== "practice"}
      count={small ? "" : "Take"}
      title={small ? `${take.result.score}%` : `${name}: ${take.result.score}%`}
      hint={`${name}, ${howTaken(take)}`}
      status=""
      statusHint=""
      strong={false}
      spoken={`Listening to ${name}, ${take.result.score}%`}
      progress={progress}
    >
      <Segmented label="What to hear" value={hear} onChange={setHear} options={HEAR} />
      <DialogButton
        testId="take-compare"
        disabled={!other}
        title={other ? "Bar by bar, next to another take" : "Keep another take to compare it with"}
        onClick={() => setComparing(true)}
      >
        Compare
      </DialogButton>
      {/* On a phone it's kept from the list */}
      <span className="hidden min-[640px]:flex">
        <DialogButton
          testId="take-keep"
          primary={isLast}
          disabled={!isLast}
          onClick={() => void keep()}
        >
          {isLast ? "Keep" : "Kept"}
        </DialogButton>
      </span>
      <DialogButton testId="take-close" title="Back to the song" onClick={close}>
        Close
      </DialogButton>
    </StepBar>
  );
}
