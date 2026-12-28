/** Piano keys on the screen, for the exercises that are answered on them */
import { useEffect, useRef, useState } from "react";
import { isBlackKey } from "@bach-to-basics/shared";
import bus from "../../engine/EventBus";
import { syncEngine } from "../../engine/SyncEngine";
import { keyName } from "../../utils/musicTheory";

/** Whole octaves around some notes. Only the Cs have a name: the rest is the exercise */
export function Keys({
  notes,
  hint,
  chosen,
}: {
  notes: number[];
  /** A key to point out */
  hint: number | null;
  /** Keys already played, that stay lit */
  chosen?: number[];
}) {
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());
  /** Keys held down here, by pointer: let go when it leaves, or the screen closes */
  const held = useRef(new Map<number, number>());

  useEffect(() => {
    const down = ({ midi, audition }: { midi: number; audition?: boolean }) => {
      if (!audition) setPressed((p) => new Set(p).add(midi));
    };
    const up = ({ midi }: { midi: number }) =>
      setPressed((p) => new Set([...p].filter((m) => m !== midi)));
    bus.on("input:note:on", down as never);
    bus.on("input:note:off", up as never);
    const keys = held.current;
    return () => {
      bus.off("input:note:on", down as never);
      bus.off("input:note:off", up as never);
      for (const midi of keys.values()) syncEngine.stopMidi(midi);
      keys.clear();
    };
  }, []);

  const letGo = (pointer: number) => {
    const midi = held.current.get(pointer);
    if (midi === undefined) return;
    held.current.delete(pointer);
    syncEngine.stopMidi(midi);
  };

  const low = Math.floor(Math.min(...notes) / 12) * 12;
  const high = Math.floor(Math.max(...notes) / 12) * 12 + 11;
  const keys = Array.from({ length: high - low + 1 }, (_, i) => low + i);
  const whites = keys.filter((m) => !isBlackKey(m));
  const width = 100 / whites.length;

  return (
    <div
      role="group"
      aria-label="Piano keys"
      style={{
        position: "relative",
        height: 130,
        maxWidth: whites.length * 48,
        margin: "0 auto",
        userSelect: "none",
        WebkitUserSelect: "none",
        touchAction: "none",
      }}
    >
      {keys.map((midi) => {
        const black = isBlackKey(midi);
        // White keys side by side; a black one over the line after the white below it
        const before = whites.filter((w) => w < midi).length;
        const lit =
          pressed.has(midi) || chosen?.includes(midi)
            ? "var(--color-success)"
            : hint === midi
              ? "var(--color-accent)"
              : null;
        return (
          <button
            key={midi}
            aria-label={keyName(midi)}
            data-midi={midi}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              held.current.set(e.pointerId, midi);
              void syncEngine.playMidi(midi, 90);
            }}
            onPointerUp={(e) => letGo(e.pointerId)}
            onPointerCancel={(e) => letGo(e.pointerId)}
            onPointerLeave={(e) => letGo(e.pointerId)}
            onClick={(e) => {
              // From the computer's keyboard (Enter, Space): there is no pointer
              if (e.detail !== 0) return;
              void syncEngine.playMidi(midi, 90);
              window.setTimeout(() => syncEngine.stopMidi(midi), 300);
            }}
            style={{
              position: "absolute",
              top: 0,
              left: `${(black ? before - 0.3 : before) * width}%`,
              width: `${(black ? 0.6 : 1) * width}%`,
              height: black ? "62%" : "100%",
              zIndex: black ? 1 : 0,
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
              padding: "0 0 6px",
              // The colours of the app's keyboard, the same in light and dark
              background: lit ?? (black ? "#1c1c24" : "#f5f5f0"),
              border: `1px solid ${black ? "#141419" : "#9a9a90"}`,
              borderRadius: "0 0 5px 5px",
              color: !lit ? "#6b7280" : lit.includes("success") ? "#111" : "var(--color-on-accent)",
              fontSize: 10,
              fontFamily: "inherit",
              cursor: "pointer",
              touchAction: "none",
            }}
          >
            {midi % 12 === 0 ? keyName(midi) : ""}
          </button>
        );
      })}
    </div>
  );
}
