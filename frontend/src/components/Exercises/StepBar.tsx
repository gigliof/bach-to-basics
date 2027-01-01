/** The bar over the practice screen that goes through steps: today's routine, or the hardest bars. */
import type { ReactNode } from "react";
import { ROUTINE_BAR_HEIGHT } from "./routineBarHeight";

export function StepBar({
  label,
  testId,
  inert,
  count,
  title,
  hint,
  status,
  statusHint,
  strong,
  spoken,
  progress,
  children,
}: {
  label: string;
  testId: string;
  inert: boolean;
  /** "1 of 5" */
  count: string;
  title: string;
  hint: string;
  status: string;
  statusHint: string;
  /** The status asks for attention */
  strong: boolean;
  /** Said by screen readers when it changes */
  spoken: string;
  /** 0 to 1 */
  progress: number;
  /** Its buttons */
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      data-testid={testId}
      inert={inert}
      className="flex-shrink-0"
      style={{ height: ROUTINE_BAR_HEIGHT, background: "var(--color-surface)" }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          height: 44,
          padding: "0 max(10px, var(--safe-right)) 0 max(10px, var(--safe-left))",
        }}
      >
        <span style={{ fontSize: 11, color: "var(--color-text-muted)", whiteSpace: "nowrap" }}>
          {count}
        </span>
        <span
          title={hint}
          className="title-hand"
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 18,
            lineHeight: 1.4, // room for the tails of g and p, which the ellipsis cuts
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {title}
        </span>
        <span
          title={statusHint}
          style={{
            fontSize: 12,
            fontWeight: strong ? 600 : 400,
            color: strong ? "var(--color-accent-text)" : "var(--color-text-muted)",
            whiteSpace: "nowrap",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {status}
        </span>
        <span className="sr-only" aria-live="polite">
          {spoken}
        </span>
        {children}
      </div>
      <div aria-hidden="true" style={{ height: 2, background: "var(--color-border)" }}>
        <div
          style={{
            height: "100%",
            width: `${Math.min(100, progress * 100)}%`,
            background: "var(--color-accent)",
          }}
        />
      </div>
    </section>
  );
}
