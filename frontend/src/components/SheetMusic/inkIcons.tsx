/** The icons of the drawing tools */
import type { InkShapeKind } from "@bach-to-basics/shared";
import { iconProps } from "./sheetToolbarStyle";

export const PenIcon = ({ size = 17 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...iconProps}>
    <path d="M17 3l4 4L8 20l-5 1 1-5L17 3z" />
    <path d="M14 6l4 4" />
  </svg>
);

export const HighlighterIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <path d="M9 11l-5 5v3h3l5-5" />
    <path d="M9 11l6-6 4 4-6 6-4-4z" />
    <path d="M3 22h8" />
  </svg>
);

export const StampIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <path d="M9 3h6v4l-1 5h4a2 2 0 012 2v2H4v-2a2 2 0 012-2h4L9 7V3z" />
    <path d="M5 20h14" />
  </svg>
);

export const TextIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <path d="M5 6V4h14v2" />
    <path d="M12 4v16" />
    <path d="M9 20h6" />
  </svg>
);

export const ShapesIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <circle cx="8" cy="9" r="5" />
    <rect x="11" y="12" width="9" height="8" rx="1" />
  </svg>
);

export const ShapeKindIcon = ({ kind }: { kind: InkShapeKind }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    {kind === "line" && <path d="M5 19L19 5" />}
    {kind === "arrow" && <path d="M5 19L19 5M11 5h8v8" />}
    {kind === "ellipse" && <ellipse cx="12" cy="12" rx="9" ry="6" />}
    {kind === "rect" && <rect x="4" y="6" width="16" height="12" rx="1" />}
  </svg>
);

export const EraserIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" {...iconProps}>
    <path d="M7 21h13" />
    <path d="M3.5 15.5l9-9a2 2 0 012.8 0l3.2 3.2a2 2 0 010 2.8L11 20H8l-4.5-4.5z" />
  </svg>
);
