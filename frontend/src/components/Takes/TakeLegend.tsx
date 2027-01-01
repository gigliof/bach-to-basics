/** Over the falling notes while a take is listened to: what the notes are. */
import type { CSSProperties } from "react";

export function TakeLegend() {
  return (
    <div
      data-testid="take-legend"
      style={{
        position: "absolute",
        top: 10,
        right: "max(12px, var(--safe-right))",
        zIndex: 2,
        display: "flex",
        gap: 12,
        padding: "5px 10px",
        fontSize: 12,
        color: "var(--color-text-muted)",
        background: "var(--color-surface)",
        border: "1px solid var(--color-border)",
        borderRadius: 8,
        pointerEvents: "none",
      }}
    >
      <Entry style={{ background: "var(--hand-right)" }}>you</Entry>
      <Entry style={{ border: "1.5px dashed var(--color-text-muted)" }}>written</Entry>
      <Entry style={{ background: "#e08a8a" }}>wrong key</Entry>
    </div>
  );
}

function Entry({ style, children }: { style: CSSProperties; children: string }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 5, whiteSpace: "nowrap" }}>
      <i style={{ width: 14, height: 10, borderRadius: 3, boxSizing: "border-box", ...style }} />
      {children}
    </span>
  );
}
