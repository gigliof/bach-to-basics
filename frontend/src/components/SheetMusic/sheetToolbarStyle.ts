import type { CSSProperties } from "react";

/** The bar of tools over the sheet: drawing on it, or fixing its notes */
export const TOOLBAR: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 4,
  padding: 5,
  borderRadius: 14,
  background: "var(--color-surface)",
  border: "1px solid var(--color-border)",
  boxShadow: "0 6px 20px rgba(0,0,0,0.22)",
  maxWidth: "calc(100vw - 16px)",
  overflowX: "auto",
};

export const iconProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};
