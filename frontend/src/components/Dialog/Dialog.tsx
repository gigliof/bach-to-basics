/**
 * The app's dialogs: a centred box over a dimmed screen (Escape or a click
 * outside closes it), its buttons, and the squared segmented control used
 * for choices in panels and dialogs. Test Mode and "Make it easier" use them.
 */
import { useEffect, useId, useRef } from "react";

export function Dialog({
  title,
  onClose,
  maxWidth = 380,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Wider for a dialog with more to set */
  maxWidth?: number;
  children: React.ReactNode;
}) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2500,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{
          // Its own layer, so .action-lines can lie between it and its contents
          position: "relative",
          isolation: "isolate",
          width: "100%",
          maxWidth,
          background: "var(--color-surface)",
          color: "var(--color-text)",
          border: "1.5px solid var(--color-line)",
          borderRadius: 12,
          boxShadow: "0 16px 48px rgba(0,0,0,0.45)",
          padding: 20,
          display: "flex",
          flexDirection: "column",
          gap: 16,
          fontSize: 13,
          lineHeight: 1.5,
        }}
      >
        <h2 id={titleId} className="title-hand" style={{ fontSize: 22 }}>
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

export function Buttons({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>{children}</div>;
}

export function DialogButton({
  primary,
  onClick,
  autoFocus,
  disabled,
  label,
  title,
  testId,
  children,
}: {
  primary?: boolean;
  onClick: () => void;
  autoFocus?: boolean;
  disabled?: boolean;
  /** Spoken instead of its text, where that alone isn't clear */
  label?: string;
  title?: string;
  testId?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);
  return (
    <button
      ref={ref}
      className="press"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={title}
      data-testid={testId}
      style={{
        flexShrink: 0,
        opacity: disabled ? 0.6 : 1,
        height: 32,
        padding: "0 14px",
        borderRadius: 10,
        fontSize: 13,
        fontWeight: 600,
        fontFamily: "inherit",
        cursor: disabled ? "default" : "pointer",
        border: "1.5px solid var(--color-line)",
        background: primary ? "var(--color-accent)" : "var(--color-surface-2)",
        color: primary ? "var(--color-on-accent)" : "var(--color-text)",
      }}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  /** What it chooses, for screen readers */
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; disabled?: boolean; title?: string }[];
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      style={{
        display: "flex",
        padding: 3,
        background: "var(--color-surface-2)",
        borderRadius: 10,
        border: "1.5px solid var(--color-line)",
        gap: 2,
      }}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            disabled={o.disabled}
            title={o.title}
            style={{
              flex: 1,
              padding: "4px 10px",
              borderRadius: 7,
              border: "none",
              background: active ? "var(--color-accent)" : "transparent",
              color: active ? "var(--color-on-accent)" : "var(--color-text-muted)",
              fontSize: 12,
              fontWeight: active ? 600 : 400,
              cursor: o.disabled ? "not-allowed" : "pointer",
              opacity: o.disabled ? 0.45 : 1,
              fontFamily: "inherit",
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** On / off, like the switches in Settings */
export function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      style={{
        display: "inline-flex",
        alignItems: "center",
        cursor: "pointer",
        flexShrink: 0,
        border: "none",
        background: "transparent",
        padding: 8,
        margin: -8,
      }}
    >
      <span
        style={{
          display: "inline-block",
          width: 38,
          height: 22,
          borderRadius: 11,
          background: checked ? "var(--color-accent)" : "var(--color-toggle-off)",
          position: "relative",
          transition: "background 0.18s",
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 3,
            left: checked ? 17 : 3,
            width: 16,
            height: 16,
            borderRadius: "50%",
            background: "white",
            transition: "left 0.18s",
            boxShadow: "0 1px 3px rgba(0,0,0,0.25)",
          }}
        />
      </span>
    </button>
  );
}
