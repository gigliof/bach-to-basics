import { useEffect, useState } from "react";
import { useAppStore } from "../../store/useAppStore";
import { useAccuracy } from "../../hooks/useAccuracy";
import bus from "../../engine/EventBus";

function scoreColor(score: number): string {
  if (score >= 80) return "var(--color-success-text)";
  if (score >= 50) return "var(--color-caution-text)";
  return "var(--color-danger-text)";
}

/**
 * Live score in the header, so it's visible in every view:
 * - during a Test Mode run: the test's score ("Test 85%")
 * - otherwise, if Live accuracy is on in Settings, while playing along on a
 *   MIDI keyboard: live accuracy. It
 *   starts counting at the player's first key (just listening doesn't score
 *   0%), and is off in wait mode, where nothing can be missed (and the
 *   waiting/playing flips would make it reset on every note).
 */
export function ScorePill() {
  const { midiEnabled, status, waitMode } = useAppStore();
  const showLive = useAppStore((s) => s.settings.showLiveAccuracy);
  const docId = useAppStore((s) => s.document?.id);
  const testLive = useAppStore((s) => (s.testState?.phase === "running" ? s.testState.live : null));

  // Has the player touched a key since playback started?
  const [played, setPlayed] = useState(false);
  useEffect(() => {
    // Only keys played along with the music: noodling while paused (or before
    // Play) mustn't start scoring, or the next run counts every note as missed
    const onKey = ({ audition }: { audition?: boolean }) => {
      if (!audition && useAppStore.getState().status === "playing") setPlayed(true);
    };
    bus.on("input:note:on", onKey);
    return () => bus.off("input:note:on", onKey);
  }, []);
  const stopped = status === "stopped";
  useEffect(() => {
    // A new run or a new song starts uncounted again
    if (stopped) setPlayed(false); // eslint-disable-line react-hooks/set-state-in-effect -- reset on stop
  }, [stopped, docId]);

  const liveAccuracy = useAccuracy(
    !testLive &&
      showLive &&
      midiEnabled &&
      !waitMode &&
      played &&
      (status === "playing" || status === "paused")
  );
  const acc = testLive ?? liveAccuracy;
  const counted = acc.correct + acc.wrong + acc.missed > 0;

  // Outside a test, only show once there's something to score
  if (!testLive && (!showLive || !midiEnabled || !counted)) return null;

  const label = testLive ? "Test" : "Accuracy";
  const color = counted ? scoreColor(acc.score) : "var(--color-text-muted)";
  return (
    <span
      role="status"
      aria-live="polite"
      aria-label={counted ? `${label} score ${acc.score} percent` : `${label} running`}
      title={
        testLive
          ? "Your score so far in this test"
          : "How accurately you're playing along (MIDI keyboard)"
      }
      className="flex items-center gap-1 text-xs font-semibold shrink-0"
      style={{
        padding: "4px 10px",
        borderRadius: 999,
        fontSize: 12,
        border: `1px solid ${counted ? `color-mix(in srgb, ${color} 50%, transparent)` : "var(--color-border)"}`,
        background: counted ? `color-mix(in srgb, ${color} 8%, transparent)` : "transparent",
        color,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <TargetIcon />
      {/* Only the number below 1180 px: the header is full with a MIDI device connected */}
      <span className="hidden min-[1180px]:inline">{label}</span>
      {counted ? `${acc.score}%` : "–"}
    </span>
  );
}

const TargetIcon = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
    style={{ flexShrink: 0 }}
  >
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
  </svg>
);
