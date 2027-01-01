/** What the settings are made of: rows, switches, choices, sliders and buttons */
import { useState, type CSSProperties, type ReactNode } from "react";
import { useAppStore } from "../../store/useAppStore";
import { type AppSettings } from "../../store/settings";

/** The settings that are only on or off */
type Switch = {
  [K in keyof AppSettings]: AppSettings[K] extends boolean ? K : never;
}[keyof AppSettings];

/** A setting's name, a word on what it does, and its control: beside it, or below if it's `wide` */
export function Row({
  label,
  hint,
  title,
  wide = false,
  dim = false,
  children,
}: {
  label: string;
  hint?: string;
  /** In full, on hover */
  title?: string;
  wide?: boolean;
  /** It depends on another setting, which is off */
  dim?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className="settings-row"
      style={{
        display: "flex",
        flexDirection: wide ? "column" : "row",
        alignItems: wide ? "stretch" : "center",
        justifyContent: "space-between",
        gap: wide ? 6 : 12,
        minHeight: 40,
        padding: wide ? "7px 0 9px" : "6px 0",
        borderRadius: 4,
      }}
    >
      <div title={title} style={{ minWidth: 0, opacity: dim ? 0.45 : 1 }}>
        <span style={{ display: "block", fontSize: 13.5, color: "var(--color-text)" }}>
          {label}
        </span>
        {hint && (
          <span
            style={{
              display: "block",
              fontSize: 11,
              marginTop: 1,
              color: "var(--color-text-muted)",
            }}
          >
            {hint}
          </span>
        )}
      </div>
      {wide ? (
        children
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          {children}
        </div>
      )}
    </div>
  );
}

/** Names some of a group's settings */
export function SubHead({ children }: { children: ReactNode }) {
  return (
    <h3
      style={{
        fontSize: 12,
        fontWeight: 400,
        color: "var(--color-text-muted)",
        marginTop: 8,
        padding: "12px 0 2px",
        borderTop: "1px solid var(--color-border)",
      }}
    >
      {children}
    </h3>
  );
}

export function Toggle({
  label,
  active,
  disabled,
  onClick,
}: {
  /** For screen readers */
  label: string;
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={active}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      style={{
        display: "inline-flex",
        flexShrink: 0,
        border: "none",
        background: "transparent",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.45 : 1,
        // Easier to press than it looks
        padding: 8,
        margin: -8,
      }}
    >
      <span
        style={{
          position: "relative",
          width: 38,
          height: 22,
          borderRadius: 11,
          background: active ? "var(--color-accent)" : "var(--color-toggle-off)",
          transition: "background 0.18s",
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 3,
            left: active ? 19 : 3,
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

/** A setting that's on or off. */
export function SwitchRow({
  setting,
  label,
  hint,
  title,
  disabled,
}: {
  setting: Switch;
  label: string;
  hint?: string;
  title?: string;
  disabled?: boolean;
}) {
  const on = useAppStore((s) => s.settings[setting]);
  const updateSettings = useAppStore((s) => s.updateSettings);
  return (
    <Row label={label} hint={hint} title={title} dim={disabled}>
      <Toggle
        label={label}
        active={on && !disabled}
        disabled={disabled}
        onClick={() => updateSettings({ [setting]: !on })}
      />
    </Row>
  );
}

export interface Option<T> {
  value: T;
  label: string;
  title?: string;
  disabled?: boolean;
}

/** One of a few, side by side, like the views in the header */
export function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
  wide = false,
}: {
  /** For screen readers */
  label: string;
  options: Option<T>[];
  value: T;
  onChange: (v: T) => void;
  wide?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      style={{
        display: "flex",
        padding: 3,
        gap: 2,
        background: "var(--color-surface-2)",
        borderRadius: 10,
        border: "1.5px solid var(--color-line)",
        flexShrink: 0,
      }}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={String(o.value)}
            role="radio"
            aria-checked={active}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            title={o.title}
            style={{
              flex: wide ? 1 : undefined,
              padding: wide ? "3px 2px" : "3px 10px",
              borderRadius: 7,
              border: "none",
              background: active ? "var(--color-accent)" : "transparent",
              color: active ? "var(--color-on-accent)" : "var(--color-text-muted)",
              fontSize: 12,
              fontWeight: active ? 600 : 400,
              fontFamily: "inherit",
              cursor: o.disabled ? "not-allowed" : "pointer",
              opacity: o.disabled ? 0.45 : 1,
              transition: "all 0.12s",
              whiteSpace: "nowrap",
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function SliderRow({
  label,
  hint,
  title,
  min,
  max,
  step = 1,
  value,
  format,
  onChange,
  wide,
  disabled,
}: {
  label: string;
  hint?: string;
  title?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  /** The value in words, as shown and as read out */
  format: (value: number) => string;
  onChange: (value: number) => void;
  /** For one with many steps */
  wide?: boolean;
  disabled?: boolean;
}) {
  // The part of the track that's filled (index.css)
  const filled = { "--fill-pct": `${((value - min) / (max - min)) * 100}%` } as CSSProperties;
  return (
    <Row label={label} hint={hint} title={title} wide={wide} dim={disabled}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, opacity: disabled ? 0.45 : 1 }}>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={label}
          aria-valuetext={format(value)}
          style={{ ...filled, ...(wide ? { flex: 1, minWidth: 0 } : { width: 130 }) }}
        />
        <span
          className="tabular-nums"
          style={{
            minWidth: 46,
            fontSize: 12,
            textAlign: "right",
            whiteSpace: "nowrap",
            color: "var(--color-text-muted)",
          }}
        >
          {format(value)}
        </span>
      </div>
    </Row>
  );
}

export function SmallButton({
  onClick,
  title,
  testId,
  disabled,
  busy,
  danger,
  children,
}: {
  onClick: () => void;
  title?: string;
  testId?: string;
  disabled?: boolean;
  busy?: boolean;
  /** Pressing it again erases something */
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="press"
      data-testid={testId}
      title={title}
      disabled={disabled || busy}
      onClick={onClick}
      style={{
        fontSize: 12,
        fontFamily: "inherit",
        padding: "4px 11px",
        borderRadius: 10,
        border: `1.5px solid ${danger ? "color-mix(in srgb, var(--color-danger) 55%, transparent)" : "var(--color-line)"}`,
        background: danger
          ? "color-mix(in srgb, var(--color-danger) 8%, transparent)"
          : "var(--color-surface-2)",
        color: danger ? "var(--color-danger-text)" : "var(--color-text)",
        cursor: busy ? "wait" : disabled ? "default" : "pointer",
        opacity: busy ? 0.6 : disabled ? 0.45 : 1,
        whiteSpace: "nowrap",
        flexShrink: 0,
      }}
    >
      {children}
    </button>
  );
}

/** Asks to be pressed twice, within three seconds */
export function ConfirmButton({
  children,
  confirm,
  busyLabel,
  title,
  testId,
  disabled,
  onConfirm,
}: {
  children: string;
  /** What it says before the second press */
  confirm: string;
  /** Shown while what it does takes its time */
  busyLabel?: string;
  title: string;
  testId: string;
  disabled?: boolean;
  onConfirm: () => void | Promise<void>;
}) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <SmallButton
      testId={testId}
      title={title}
      disabled={disabled}
      busy={busy}
      danger={sure}
      onClick={() => {
        if (!sure) {
          setSure(true);
          setTimeout(() => setSure(false), 3000);
          return;
        }
        setSure(false);
        if (onConfirm()) setBusy(true);
      }}
    >
      {busy ? (busyLabel ?? children) : sure ? confirm : children}
    </SmallButton>
  );
}
