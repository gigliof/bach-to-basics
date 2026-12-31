import { useRef } from "react";
import { useAppState, useAppStore } from "../../store/useAppStore";
import { formatTime } from "../../utils/formatTime";

/** The time, and the bar to move through the piece. On its own, as it's redrawn all the time */
export function ProgressBar() {
  const {
    currentSeconds,
    loopStart,
    loopEnd,
    document: doc,
    seek,
  } = useAppState("currentSeconds", "loopStart", "loopEnd", "document", "seek");
  const total = doc?.totalDuration ?? 0;
  const progress = total > 0 ? Math.min(1, currentSeconds / total) : 0;
  const loopActive = loopStart !== null && loopEnd !== null;

  // Click or drag (mouse, finger, Pencil) to move through the
  // piece. Playback pauses while dragging and carries on from where you let go;
  // seeks are batched to one per frame so a fast drag stays smooth.
  const drag = useRef<{ resume: boolean; frame: number | null; to: number } | null>(null);
  const positionAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * total;
  };
  const seekSoon = (to: number) => {
    const d = drag.current;
    if (!d) return;
    d.to = to;
    if (d.frame === null)
      d.frame = requestAnimationFrame(() => {
        if (!drag.current) return;
        drag.current.frame = null;
        seek(drag.current.to);
      });
  };
  const onProgressDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!total || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = useAppStore.getState().status;
    const resume = s === "playing" || s === "waiting";
    if (resume) useAppStore.getState().pause();
    drag.current = { resume, frame: null, to: 0 };
    seekSoon(positionAt(e));
  };
  const onProgressMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current) seekSoon(positionAt(e));
  };
  const onProgressUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (d.frame !== null) cancelAnimationFrame(d.frame);
    if (e.type !== "pointercancel") seek(positionAt(e));
    if (d.resume) useAppStore.getState().play();
  };

  return (
    <div className="flex items-center gap-2" style={{ marginLeft: -12, marginRight: -12 }}>
      <span
        className="text-xs tabular-nums w-9 shrink-0 text-right"
        style={{ color: "var(--color-text-muted)", paddingLeft: 12 }}
        aria-label="current time"
      >
        {formatTime(currentSeconds)}
      </span>

      {/* Enlarged hit area (vertical padding) around the visual bar */}
      <div
        className="flex-1 relative cursor-pointer"
        // touch-action none: a finger drag scrubs instead of scrolling the page
        style={{ padding: "8px 0", margin: "-8px 0", touchAction: "none" }}
        onPointerDown={onProgressDown}
        onPointerMove={onProgressMove}
        onPointerUp={onProgressUp}
        onPointerCancel={onProgressUp}
        role="slider"
        aria-label="Playback position"
        aria-valuenow={Math.round(progress * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="relative rounded-full"
          style={{ height: 6, background: "var(--color-surface-3)" }}
        >
          {/* Loop region */}
          {loopActive && total > 0 && (
            <div
              className="absolute top-0 h-full"
              style={{
                left: `${(loopStart! / total) * 100}%`,
                width: `${((loopEnd! - loopStart!) / total) * 100}%`,
                background: "var(--color-accent)",
                opacity: 0.25,
              }}
            />
          )}
          {/* Playhead fill */}
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ width: `${progress * 100}%`, background: "var(--color-accent)" }}
          />
          {/* Thumb - clamped so it never bleeds outside the track */}
          <div
            style={{
              position: "absolute",
              top: "50%",
              left: `clamp(7px, ${progress * 100}%, calc(100% - 7px))`,
              transform: "translate(-50%, -50%)",
              width: 14,
              height: 14,
              borderRadius: "50%",
              background: "white",
              boxShadow: "0 0 0 2px var(--color-accent), 0 1px 4px rgba(0,0,0,0.3)",
              pointerEvents: "none",
            }}
          />
        </div>
      </div>

      <span
        className="text-xs tabular-nums w-9 shrink-0"
        style={{ color: "var(--color-text-muted)", paddingRight: 12 }}
        aria-label="total duration"
      >
        {formatTime(total)}
      </span>
    </div>
  );
}
