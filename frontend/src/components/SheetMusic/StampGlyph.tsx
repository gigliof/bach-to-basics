import type { InkColor, InkStampKind } from "@bach-to-basics/shared";
import { STAMPS, inkCss } from "../../utils/sheetInk";
import { MUSIC_FONT } from "./inkTools";

/** A stamp's glyph centred on (x, y) */
export function StampGlyph({
  id,
  x,
  y,
  stamp,
  color,
  fontPx,
  notation,
  opacity = 1,
}: {
  id?: string;
  x: number;
  y: number;
  stamp: InkStampKind;
  color: InkColor;
  fontPx: number;
  notation: string;
  opacity?: number;
}) {
  const def = STAMPS[stamp];
  const [x0, y0, x1, y1] = def.box;
  return (
    <text
      data-ink-stamp={id}
      x={x - ((x0 + x1) / 2) * fontPx}
      y={y + ((y0 + y1) / 2) * fontPx}
      fontFamily={MUSIC_FONT}
      fontSize={fontPx}
      fill={inkCss(color, "stamp", notation)}
      opacity={opacity}
    >
      {def.char}
    </text>
  );
}
