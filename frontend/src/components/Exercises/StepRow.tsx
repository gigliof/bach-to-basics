/** Steps to practise, one under the other: today's routine, or a unit of the course. */
import { useState, type ReactNode } from "react";
import { Bach } from "../Bach/Bach";

/** What the steps are, how far along, and the button to go on with */
export function StepsHead({
  title,
  detail,
  happy,
  children,
}: {
  title: string;
  detail: string;
  /** All done: Bach is pleased */
  happy: boolean;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        marginBottom: 8,
      }}
    >
      {happy && <Bach size={44} mood="happy" />}
      <div style={{ flex: 1 }}>
        <h2 className="title-hand" style={{ fontSize: 22 }}>
          {title}
        </h2>
        <p style={{ minHeight: 17, fontSize: 11, color: "var(--color-text-muted)" }}>{detail}</p>
      </div>
      {children}
    </div>
  );
}

export function StepList({ children }: { children: ReactNode }) {
  return (
    <ol
      aria-label="Steps"
      style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}
    >
      {children}
    </ol>
  );
}

export function StepRow({
  testId,
  mark,
  done,
  title,
  detail,
  onOpen,
  aside,
  button,
}: {
  testId: string;
  /** Its number, or a tick */
  mark: ReactNode;
  done: boolean;
  title: string;
  detail: string;
  onOpen: () => void;
  /** At the right of the row, part of what opens it */
  aside: ReactNode;
  /** And a button of its own, after that */
  button: ReactNode;
}) {
  const [hover, setHover] = useState(false);
  return (
    <li
      data-testid={testId}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "flex",
        alignItems: "center",
        paddingRight: 10,
        background: "var(--color-surface)",
        border: `1.5px solid ${hover ? "var(--color-accent)" : "var(--color-line)"}`,
        borderRadius: 12,
        boxShadow: hover
          ? "0 4px 16px color-mix(in srgb, var(--color-accent) 12%, transparent)"
          : "none",
        transition: "border-color 0.12s, box-shadow 0.12s",
      }}
    >
      <button
        onClick={onOpen}
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "12px 10px 12px 14px",
          border: "none",
          borderRadius: 12,
          background: "transparent",
          fontFamily: "inherit",
          textAlign: "left",
          cursor: "pointer",
        }}
      >
        <span
          style={{
            width: 26,
            height: 26,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 10,
            fontSize: 12,
            fontWeight: 600,
            background: done ? "var(--color-success-subtle)" : "var(--color-accent-subtle)",
            color: done ? "var(--color-success-text)" : "var(--color-accent-text)",
          }}
        >
          {mark}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span
            className="title-hand"
            style={{
              display: "block",
              fontSize: 18,
              lineHeight: 1.4, // room for the tails of g and p, which the ellipsis cuts
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {title}
          </span>
          <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>{detail}</span>
        </span>
        {aside}
      </button>
      {button}
    </li>
  );
}

export const CheckIcon = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" role="img" aria-label="Done">
    <path
      d="M3 8.5l3.2 3.2L13 5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
