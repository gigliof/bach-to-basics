/**
 * The photo or PDF a score was read from, next to the sheet music, to spot
 * what the reading got wrong (a missed accidental, a wrong rhythm).
 *
 * A photo can be zoomed; a PDF opens in the browser's own viewer, which has
 * its zoom and pages.
 */
import { useEffect, useMemo, useState } from "react";
import type { OriginalSource } from "@bach-to-basics/shared";
import { PDF, safeType } from "../../utils/originalFile";
import { BarButton } from "./BarButton";

const ZOOMS = [100, 150, 200, 300];

export function OriginalPanel({
  original,
  onClose,
}: {
  original: OriginalSource;
  onClose: () => void;
}) {
  const url = useMemo(
    () => URL.createObjectURL(new Blob([original.data], { type: safeType(original) })),
    [original]
  );
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const isPdf = safeType(original) === PDF;
  const [zoom, setZoom] = useState(100);
  const step = (dir: 1 | -1) =>
    setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + dir))]!);

  return (
    <section
      aria-label="Original"
      data-testid="original-panel"
      className="original-panel"
      style={{
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        minHeight: 0,
        background: "var(--color-surface)",
      }}
    >
      {/* Its own small bar: what this is, zoom, close */}
      <div
        className="flex items-center gap-1.5 shrink-0"
        style={{
          height: 40,
          padding: "0 8px 0 12px",
          borderBottom: "1px solid var(--color-border)",
        }}
      >
        <span className="text-label" style={{ flex: 1, minWidth: 0 }}>
          {isPdf ? "Original PDF" : "Original photo"}
        </span>
        {!isPdf && (
          <>
            <BarButton label="Zoom out" onClick={() => step(-1)} disabled={zoom === ZOOMS[0]}>
              −
            </BarButton>
            <span
              style={{
                fontSize: 11,
                width: 38,
                textAlign: "center",
                color: "var(--color-text-muted)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {zoom}%
            </span>
            <BarButton
              label="Zoom in"
              onClick={() => step(1)}
              disabled={zoom === ZOOMS[ZOOMS.length - 1]}
            >
              +
            </BarButton>
          </>
        )}
        <BarButton label="Hide the original" onClick={onClose}>
          ×
        </BarButton>
      </div>

      {isPdf ? (
        <iframe title="Original PDF" src={url} style={{ flex: 1, width: "100%", border: "none" }} />
      ) : (
        <div
          style={{ flex: 1, minHeight: 0, overflow: "auto", background: "var(--color-notes-bg)" }}
        >
          <img
            src={url}
            alt="The photo the sheet music was read from"
            style={{ display: "block", width: `${zoom}%`, maxWidth: "none", height: "auto" }}
          />
        </div>
      )}
    </section>
  );
}
