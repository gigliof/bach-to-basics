/** Playing from memory: what to learn, and how it went. */
import { useMemo, useState } from "react";
import type { TestHand } from "../../engine/TestScorer";
import {
  usePractiseBars,
  type MemorySession,
  type PractiseSession,
} from "../../store/practiseBars";
import { useAppStore } from "../../store/useAppStore";
import { CLEAN_SCORE, capital, playedBars } from "../../utils/hardBars";
import {
  barsList,
  chapterAt,
  chapterLabel,
  chaptersOf,
  type ChapterSize,
} from "../../utils/memory";
import { Buttons, Dialog, DialogButton, Segmented } from "../Dialog/Dialog";
import { PassesDone } from "./PassesDone";

type HandChoice = TestHand | "both";
type SizeChoice = "4" | "8" | "all";

// Remembered for the next time
let lastSize: SizeChoice = "8";
let lastHands: HandChoice = "both";

export function MemorySetup() {
  const { setChoosing, learn } = usePractiseBars.getState();
  const doc = useAppStore((s) => s.document);
  const midiEnabled = useAppStore((s) => s.midiEnabled);
  const loopStart = useAppStore((s) => s.loopStart);
  const loopEnd = useAppStore((s) => s.loopEnd);
  const seconds = useAppStore((s) => s.currentSeconds);
  const [size, setSize] = useState<SizeChoice>(lastSize);
  const [hands, setHands] = useState<HandChoice>(lastHands);
  const bars = useMemo(() => (doc ? playedBars(doc) : []), [doc]);
  const looped = loopStart !== null && loopEnd !== null && loopEnd > loopStart;
  const chapters = useMemo(() => {
    const wanted: ChapterSize = size === "all" ? "all" : size === "4" ? 4 : 8;
    return chaptersOf(bars, wanted, looped ? { start: loopStart, end: loopEnd } : null);
  }, [bars, size, looped, loopStart, loopEnd]);
  // From where the piece stands
  const index = chapterAt(chapters, bars, seconds);
  const chapter = chapters[index];
  const close = () => setChoosing(false);
  const start = () => {
    lastSize = size;
    lastHands = hands;
    learn(chapters, index, hands === "both" ? ["left", "right"] : [hands]);
  };
  const small = { marginTop: 6, fontSize: 12, color: "var(--color-text-muted)" };

  return (
    <Dialog title="Play from memory" onClose={close}>
      <p style={{ margin: 0, color: "var(--color-text-muted)" }}>
        The sheet disappears bar by bar as you learn it.
      </p>

      {looped ? (
        <div>
          <div style={{ fontWeight: 600 }}>The loop</div>
          {chapter && <div style={small}>{capital(chapterLabel(chapter))}.</div>}
        </div>
      ) : (
        <div>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>At a time</div>
          <Segmented
            label="How much to learn at a time"
            value={size}
            onChange={setSize}
            options={[
              { value: "4", label: "4 bars" },
              { value: "8", label: "8 bars" },
              { value: "all", label: "Whole piece" },
            ]}
          />
          {chapter && <div style={small}>Starts with {chapterLabel(chapter)}.</div>}
        </div>
      )}

      <div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>Hands</div>
        <Segmented
          label="Hands to learn"
          value={hands}
          onChange={setHands}
          options={[
            { value: "left", label: "Left" },
            { value: "both", label: "Both" },
            { value: "right", label: "Right" },
          ]}
        />
        <div style={small}>
          {hands === "both"
            ? "You play every note."
            : `You play the ${hands} hand; the app plays the other.`}
        </div>
      </div>

      {!midiEnabled && (
        <div style={{ fontSize: 12, color: "var(--color-warning-text)" }}>
          No MIDI keyboard connected. Play on the on-screen keys, or press Next when you know it.
        </div>
      )}

      <Buttons>
        <DialogButton onClick={close}>Cancel</DialogButton>
        <DialogButton primary autoFocus disabled={!chapter} testId="memory-start" onClick={start}>
          Start
        </DialogButton>
      </Buttons>
    </Dialog>
  );
}

export function MemoryDone({
  session,
  memory,
}: {
  session: PractiseSession;
  memory: MemorySession;
}) {
  const { learn, end } = usePractiseBars.getState();
  const { chapters, index, forgotten } = memory;
  const following = chapters[index + 1];
  const score = session.done?.score ?? null;
  return (
    <PassesDone
      title={`${capital(chapterLabel(chapters[index]!))} from memory`}
      score={score}
      verdict={score !== null && score >= CLEAN_SCORE ? "You know it" : "Nearly there"}
      note={forgotten.length ? `Forgot on the way: ${barsList(forgotten)}.` : "Nothing forgotten."}
      onClose={end}
    >
      <DialogButton
        primary={!following}
        autoFocus={!following}
        onClick={() => learn(chapters, index, session.tested, true)}
      >
        Play it again
      </DialogButton>
      {following && (
        <DialogButton
          primary
          autoFocus
          testId="memory-next"
          onClick={() => learn(chapters, index + 1, session.tested)}
        >
          {following.whole ? "Play the whole piece" : `Learn ${chapterLabel(following)}`}
        </DialogButton>
      )}
    </PassesDone>
  );
}
