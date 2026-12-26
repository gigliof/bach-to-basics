/** The card a round of questions happens in: note reading and ear training */
import type { ReactNode } from "react";
import { DialogButton } from "../Dialog/Dialog";
import { Pill } from "../Library/LibraryView";

export function RoundCard({
  label,
  testId,
  progress,
  best,
  bestTitle,
  actions,
  children,
}: {
  label: string;
  testId: string;
  /** "Note 4 of 20 · 3 right" */
  progress: string;
  /** The best round so far, if there is one */
  best: string | null;
  bestTitle: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      data-testid={testId}
      style={{
        padding: "14px 16px 16px",
        background: "var(--color-surface)",
        border: "1px solid var(--color-border)",
        borderRadius: 12,
      }}
    >
      <div
        style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, minHeight: 32 }}
      >
        <span style={{ fontSize: 12, color: "var(--color-text-muted)" }}>{progress}</span>
        {best && (
          <Pill tone="muted" title={bestTitle}>
            Best {best}
          </Pill>
        )}
        <span style={{ display: "flex", gap: 8, marginLeft: "auto" }}>{actions}</span>
      </div>
      {children}
    </section>
  );
}

/** What to do, or how the answer was */
export function RoundMessage({ right, children }: { right: boolean; children: ReactNode }) {
  return (
    <p
      role="status"
      style={{
        minHeight: 20,
        margin: "4px 0 14px",
        textAlign: "center",
        fontSize: 13,
        fontWeight: right ? 600 : 400,
        color: right ? "var(--color-success-text)" : "var(--color-text-muted)",
      }}
    >
      {children}
    </p>
  );
}

export function RoundResults({
  right,
  total,
  detail = "",
  isBest,
  missed,
  onAgain,
}: {
  right: number;
  total: number;
  /** After "right at the first try" */
  detail?: string;
  isBest: boolean;
  /** Names of what was missed */
  missed: string[];
  onAgain: () => void;
}) {
  return (
    <div role="status" style={{ padding: "28px 0 32px", textAlign: "center" }}>
      <p style={{ fontSize: 28, fontWeight: 600, color: "var(--color-text)" }}>
        {right} of {total}
      </p>
      <p style={{ marginTop: 4, fontSize: 13, color: "var(--color-text-muted)" }}>
        right at the first try{detail}
        {isBest && ". Your best round so far!"}
      </p>
      {missed.length > 0 && (
        <p style={{ marginTop: 12, fontSize: 13, color: "var(--color-text)" }}>
          To look at again: {missed.join(", ")}
        </p>
      )}
      <div style={{ display: "flex", justifyContent: "center", marginTop: 16 }}>
        <DialogButton primary onClick={onAgain} autoFocus>
          Another round
        </DialogButton>
      </div>
    </div>
  );
}
