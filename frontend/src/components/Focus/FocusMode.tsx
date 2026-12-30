/**
 * Focus mode's corner pill (Play / Pause, and the way out) and its icons. The
 * mode itself is hooks/useFocusMode.ts.
 */
import { useAppStore } from "../../store/useAppStore";

/** The corner pill in focus mode: Play / Pause, and back to the full app */
export function FocusControls({ onExit }: { onExit: () => void }) {
  const status = useAppStore((s) => s.status);
  const play = useAppStore((s) => s.play);
  const pause = useAppStore((s) => s.pause);
  const playing = status === "playing" || status === "waiting";
  return (
    <div
      role="toolbar"
      aria-label="Focus mode"
      data-testid="focus-controls"
      className="focus-controls"
      style={{
        position: "fixed",
        top: 10,
        right: "max(10px, var(--safe-right))",
        zIndex: 60,
        display: "flex",
        gap: 4,
        padding: "4px 4px 7px",
        borderRadius: 10,
        background: "var(--color-surface)",
        border: "1.5px solid var(--color-line)",
        boxShadow: "0 6px 20px rgba(0,0,0,0.22)",
      }}
    >
      <PillButton
        label={playing ? "Pause" : "Play"}
        onClick={() => (playing ? pause() : play())}
        accent
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </PillButton>
      <PillButton label="Leave focus mode (Esc)" onClick={onExit}>
        <ExitFocusIcon />
      </PillButton>
    </div>
  );
}

function PillButton({
  label,
  onClick,
  accent,
  children,
}: {
  label: string;
  onClick: () => void;
  accent?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`touch-hit hit-inner${accent ? " press" : ""}`}
      style={{
        width: 32,
        height: 32,
        borderRadius: 10,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        border: "1.5px solid var(--color-line)",
        background: accent ? "var(--color-accent)" : "var(--color-surface-2)",
        color: accent ? "var(--color-on-accent)" : "var(--color-text-muted)",
      }}
    >
      {children}
    </button>
  );
}

const iconProps = {
  width: 14,
  height: 14,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

/** Four corners pointing out */
export const FocusIcon = () => (
  <svg {...iconProps}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </svg>
);

/** Four corners pointing in */
const ExitFocusIcon = () => (
  <svg {...iconProps}>
    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
  </svg>
);

const PlayIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M7 4l13 8-13 8z" />
  </svg>
);

const PauseIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
  </svg>
);
