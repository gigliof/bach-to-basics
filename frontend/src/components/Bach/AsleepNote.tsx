import type { ReactNode } from "react";
import { Bach } from "./Bach";

/** An empty list: Bach asleep, a title, and what would fill it */
export function AsleepNote({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 6,
        padding: "48px 20px",
        textAlign: "center",
        fontSize: 13,
        lineHeight: 1.6,
        color: "var(--color-text-muted)",
      }}
    >
      <Bach size={170} mood="asleep" />
      <h2 className="title-hand" style={{ fontSize: 28, marginTop: 14 }}>
        {title}
      </h2>
      {children}
    </div>
  );
}
