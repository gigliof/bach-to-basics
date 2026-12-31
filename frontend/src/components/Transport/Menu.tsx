import type { CSSProperties, ReactNode } from "react";

/** The box of a menu, above its button (hooks/usePopover.ts places it) */
export function Menu({ place, children }: { place: CSSProperties; children: ReactNode }) {
  return (
    <div
      role="menu"
      style={{
        ...place,
        zIndex: 1100,
        minWidth: 210,
        padding: 6,
        background: "var(--color-surface)",
        border: "1.5px solid var(--color-line)",
        borderRadius: 10,
        boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
        display: "flex",
        flexDirection: "column",
        gap: 2,
      }}
    >
      {children}
    </div>
  );
}

export const MenuLine = () => (
  <div
    role="separator"
    style={{ height: 1, flexShrink: 0, margin: "4px 6px", background: "var(--color-border)" }}
  />
);

export const MenuHeading = ({ children }: { children: ReactNode }) => (
  <div style={{ padding: "4px 10px", fontSize: 11, color: "var(--color-text-muted)" }}>
    {children}
  </div>
);

export interface MenuItemProps {
  label: string;
  sublabel: string;
  enabled: boolean;
  onClick: () => void;
  disabledReason?: string;
  /** In place of "Save as <sublabel>" */
  title?: string;
  /** For what stays on until chosen again: whether it is */
  on?: boolean;
}

export function MenuItem({
  label,
  sublabel,
  enabled,
  onClick,
  disabledReason,
  title,
  on,
}: MenuItemProps) {
  return (
    <button
      role={on === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={on}
      onClick={enabled ? onClick : undefined}
      disabled={!enabled}
      title={enabled ? (title ?? `Save as ${sublabel}`) : disabledReason}
      style={{
        display: "flex",
        flexShrink: 0,
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 12,
        padding: "8px 10px",
        background: "transparent",
        border: "none",
        borderRadius: 5,
        cursor: enabled ? "pointer" : "not-allowed",
        opacity: enabled ? 1 : 0.45,
        color: on ? "var(--color-accent-text)" : "var(--color-text)",
        fontSize: 13,
        fontWeight: 500,
        fontFamily: "inherit",
        textAlign: "left",
        transition: "background 0.1s",
      }}
      onMouseEnter={(e) => {
        if (enabled) (e.currentTarget as HTMLElement).style.background = "var(--color-surface-2)";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.background = "transparent";
      }}
    >
      <span>{label}</span>
      <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>{sublabel}</span>
    </button>
  );
}
