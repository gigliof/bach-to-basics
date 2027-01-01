/** What the drawing and its toolbar both need to know about the tools */
import type { InkShapeKind, InkStampKind } from "@bach-to-basics/shared";
import { isShapeKind, isStampKind } from "../../utils/sheetInk";

/** Highlighter strokes are see-through so the notes stay readable */
export const HIGHLIGHTER_OPACITY = 0.38;
/** The family alphaTab registers Bravura under; stamps use the same glyphs */
export const MUSIC_FONT = "alphaTab";

/** The stamp the toolbar has selected (falls back if settings hold an old name) */
export const currentStamp = (stamp: string): InkStampKind => (isStampKind(stamp) ? stamp : "mf");
export const currentShape = (shape: string): InkShapeKind =>
  isShapeKind(shape) ? shape : "ellipse";

export const SHAPE_LABELS: Record<InkShapeKind, string> = {
  line: "line",
  arrow: "arrow",
  ellipse: "ellipse",
  rect: "rectangle",
};
