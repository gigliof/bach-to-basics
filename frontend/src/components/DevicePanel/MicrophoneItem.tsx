/** The microphone in the header's input menu, and its level in the button. */
import { useEffect, useRef } from "react";
import { hasMicrophone, microphoneLevel, useMicrophone } from "../../store/microphone";
import { Toggle } from "../Settings/controls";

export function MicrophoneItem({ onStart }: { onStart: () => void }) {
  const { status, sound, start, stop, setSound } = useMicrophone();
  const on = status === "on";
  const possible = hasMicrophone();
  return (
    <div style={{ borderTop: "1px solid var(--color-border)", padding: "4px 0" }}>
      <button
        onClick={() => {
          if (on) return;
          onStart();
          void start();
        }}
        disabled={!possible || status === "starting"}
        aria-pressed={on}
        className="w-full text-left text-xs transition-colors flex items-center gap-2"
        style={{
          ...item,
          background: on ? "var(--color-accent-subtle)" : "transparent",
          color: on ? "var(--color-accent)" : "var(--color-text)",
          cursor: possible ? "pointer" : "not-allowed",
          opacity: possible ? 1 : 0.55,
        }}
      >
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ background: on ? "var(--color-success)" : "var(--color-border)" }}
        />
        <span>
          Microphone
          <Small>
            {!possible
              ? "Only at https:// or localhost"
              : status === "starting"
                ? "Allow it in the browser"
                : "Hears any piano, for Wait"}
          </Small>
        </span>
        {on && (
          <span
            className="text-xs"
            style={{ marginLeft: "auto", color: "var(--color-success-text)" }}
          >
            ✓
          </span>
        )}
      </button>
      {on && (
        <>
          <div className="text-xs flex items-center justify-between gap-2" style={item}>
            <span>
              Sound from the app
              <Small>Only with headphones on</Small>
            </span>
            <Toggle label="Sound from the app" active={sound} onClick={() => setSound(!sound)} />
          </div>
          <button
            onClick={stop}
            className="w-full text-left text-xs transition-colors"
            style={{ ...item, color: "var(--color-danger-text)", cursor: "pointer" }}
          >
            Stop listening
          </button>
        </>
      )}
    </div>
  );
}

const item: React.CSSProperties = {
  padding: "8px 12px",
  background: "transparent",
  border: "none",
};

const Small = ({ children }: { children: string }) => (
  <span style={{ display: "block", fontSize: 11, color: "var(--color-text-muted)" }}>
    {children}
  </span>
);

/** Three bars that move with what the microphone hears */
export function LevelBars() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const timer = setInterval(
      () => ref.current?.style.setProperty("--level", microphoneLevel().toFixed(2)),
      100
    );
    return () => clearInterval(timer);
  }, []);
  return (
    <span ref={ref} aria-hidden="true" className="level-bars">
      <i />
      <i />
      <i />
    </span>
  );
}
