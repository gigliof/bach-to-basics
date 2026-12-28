import type { ReactNode } from "react";

/** A small button of the bottom bar, tinted while what it turns on is on */
export function ChipBtn({
  testId,
  active,
  onClick,
  title,
  "aria-label": ariaLabel,
  "aria-pressed": ariaPressed,
  "aria-expanded": ariaExpanded,
  "aria-haspopup": ariaHasPopup,
  children,
  disabled,
}: {
  testId?: string;
  active: boolean;
  onClick: () => void;
  title?: string;
  "aria-label"?: string;
  "aria-pressed"?: boolean;
  "aria-expanded"?: boolean;
  "aria-haspopup"?: "menu";
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      data-testid={testId}
      onClick={onClick}
      title={title}
      aria-label={ariaLabel ?? title}
      aria-pressed={ariaPressed}
      aria-expanded={ariaExpanded}
      aria-haspopup={ariaHasPopup}
      disabled={disabled}
      className="flex items-center gap-1 text-xs font-medium transition-all shrink-0 touch-hit"
      style={{
        height: 32,
        borderRadius: 7,
        padding: "0 8px",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.45 : 1,
        fontFamily: "inherit",
        ...(active
          ? {
              background: "var(--color-accent-subtle)",
              color: "var(--color-accent-text)",
              border: "1px solid var(--color-accent-subtle-border)",
            }
          : {
              background: "var(--color-surface-2)",
              color: "var(--color-text-muted)",
              border: "1px solid var(--color-border)",
            }),
      }}
    >
      {children}
    </button>
  );
}
