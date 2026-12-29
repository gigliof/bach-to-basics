/** What the steps of the video panel are made of */
import { column } from "./shared";

/** Something else to do, quieter than the step's button */
export function QuietLink({
  label,
  on,
  disabled,
  onClick,
  children,
}: {
  /** Spoken instead of its text, where that alone isn't clear */
  label?: string;
  /** For one that shows and hides something */
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-expanded={on}
      className="quiet-link touch-hit hit-link"
    >
      {children}
    </button>
  );
}

export function Heading({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="title-hand" style={{ fontSize: 22 }}>
        {title}
      </h2>
      <p style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-text-muted)" }}>{children}</p>
    </div>
  );
}

export function Problem({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p
      id={id}
      aria-live="polite"
      style={{
        fontSize: 12,
        lineHeight: 1.5,
        color: "var(--color-danger-text)",
        marginBottom: children ? 0 : -column.gap, // empty, it takes no room
      }}
    >
      {children}
    </p>
  );
}

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        minHeight: 32,
      }}
    >
      <span style={{ fontSize: 13, color: "var(--color-text)" }}>{label}</span>
      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>{children}</span>
    </div>
  );
}

/** The big button to tap on the beat */
export function TapButton({
  label,
  disabled,
  dim,
  onTap,
}: {
  label: string;
  disabled: boolean;
  dim: boolean;
  onTap: () => void;
}) {
  return (
    <button
      // On the way down: a click comes when the finger lifts, too late for the beat
      onPointerDown={(e) => e.button === 0 && onTap()}
      onClick={(e) => e.detail === 0 && onTap()}
      disabled={disabled}
      data-testid="video-tap"
      className="press"
      style={{
        height: 56,
        border: "1.5px solid var(--color-line)",
        borderRadius: 10,
        fontSize: 16,
        fontWeight: 600,
        fontFamily: "inherit",
        background: "var(--color-accent)",
        color: "var(--color-on-accent)",
        opacity: dim ? 0.6 : 1,
        cursor: disabled ? "default" : "pointer",
        touchAction: "manipulation",
        userSelect: "none",
      }}
    >
      {label}
    </button>
  );
}
