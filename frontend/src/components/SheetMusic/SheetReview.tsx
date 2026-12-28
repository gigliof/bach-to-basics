/**
 * The mistakes of the last Test, on the sheet: notes missed (hollow), wrong
 * keys (a cross where they'd be written, with their name), and notes played
 * early or late (an arrow). The bars with the most are shaded, and the bar of
 * tools can loop them.
 */
import { useEffect, useMemo, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useAppStore } from "../../store/useAppStore";
import type { SheetBarBox } from "../../utils/sheetEditing";
import type { SheetNoteBox } from "../../utils/sheetNoteLabels";
import type { StaffBox } from "../../utils/sheetStaves";
import { offTimeCount, reviewOnSheet, type ReviewMark } from "../../utils/testReview";
import { DoneButton, SheetDock } from "./SheetToolbar";
import { TOOLBAR, iconProps } from "./sheetToolbarStyle";

const MISSED = "var(--color-caution-text)";
const WRONG = "var(--color-danger-text)";
const OFF_TIME = "var(--color-accent-text)";

const ARROW = { early: "M20 12H5M11 6l-6 6 6 6", late: "M4 12h15M13 6l6 6-6 6" };
const CROSS = "M6 6l12 12M18 6L6 18";

const Icon = ({ d, color, size = 14 }: { d: string; color: string; size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    aria-hidden="true"
    {...iconProps}
    strokeWidth={3.2}
    style={{ color, display: "block", flexShrink: 0 }}
  >
    <path d={d} />
  </svg>
);

export function SheetReview({
  boxes,
  bars,
  staves,
  areaRef,
  offsetX,
  offsetY,
  paper,
  dockBelow,
}: {
  boxes: SheetNoteBox[];
  bars: SheetBarBox[];
  staves: StaffBox[];
  /** The sheet's visible area: the bar docks to it */
  areaRef: RefObject<HTMLElement | null>;
  offsetX: number;
  offsetY: number;
  paper: string;
  dockBelow: boolean;
}) {
  const doc = useAppStore((s) => s.document);
  const last = useAppStore((s) => s.testReview);
  const open = useAppStore((s) => s.reviewOpen);
  const useFlats = useAppStore((s) => s.settings.useFlats);
  const named = useAppStore((s) => s.settings.sheetNoteLabelMode !== "none");
  const loopStart = useAppStore((s) => s.loopStart);
  const loopEnd = useAppStore((s) => s.loopEnd);
  const setReviewOpen = useAppStore((s) => s.setReviewOpen);

  const result = open && doc && last?.docId === doc.id ? last.result : null;
  const review = useMemo(
    () =>
      result && doc && boxes.length
        ? reviewOnSheet(result, doc, boxes, bars, staves, useFlats)
        : null,
    [result, doc, boxes, bars, staves, useFlats]
  );

  // Start at the bars that went worst
  const weakBar = review?.weak ? bars.find((b) => b.index === review.weak!.from) : undefined;
  useEffect(() => {
    const area = areaRef.current;
    if (!weakBar || !area || useAppStore.getState().status === "playing") return;
    if (dockBelow) area.scrollTo({ left: weakBar.x - area.clientWidth * 0.2 });
    else area.scrollTo({ top: weakBar.y - area.clientHeight * 0.25 });
  }, [weakBar, areaRef, dockBelow]);

  useEffect(() => {
    if (!result) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setReviewOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result, setReviewOpen]);

  if (!result || !review) return null;
  const { weak } = review;
  const looping = !!weak && loopStart === weak.start && loopEnd === weak.end;
  const loop = () => {
    if (!weak) return;
    const app = useAppStore.getState();
    if (looping) return app.setLoopPoints(null, null);
    app.setLoopPoints(weak.start, weak.end);
    app.seek(weak.start);
  };
  const overlay = (style: CSSProperties): CSSProperties => ({
    position: "absolute",
    pointerEvents: "none",
    zIndex: 5,
    ...style,
  });

  return (
    <>
      {weak &&
        bars
          .filter((b) => b.index >= weak.from && b.index <= weak.to)
          .map((b) => (
            <div
              key={b.index}
              data-testid="review-weak-bar"
              style={overlay({
                left: offsetX + b.x,
                top: offsetY + b.y,
                width: b.w,
                height: b.h,
                zIndex: 1,
                background: "color-mix(in srgb, var(--color-accent) 8%, transparent)",
              })}
            />
          ))}

      {review.marks.map(({ kind, box }, i) =>
        kind === "missed" ? (
          <span
            key={i}
            data-testid="review-missed"
            style={overlay({
              left: offsetX + box.x + box.w / 2,
              top: offsetY + box.y + box.h / 2,
              width: box.w + (named ? 8 : 3),
              height: box.h + (named ? 8 : 3),
              boxSizing: "border-box",
              transform: `translate(-50%, -50%) rotate(${named ? 0 : -18}deg)`,
              borderRadius: "50%",
              border: `2px solid ${MISSED}`,
              // Hollow, unless its name is written there
              background: named ? "transparent" : paper,
              zIndex: 6,
            })}
          />
        ) : (
          <span
            key={i}
            data-testid={`review-${kind}`}
            style={overlay({
              left: offsetX + box.x + box.w / 2,
              top: offsetY + arrowTop(box, review.marks, staves),
              transform: "translate(-50%, -100%)",
              zIndex: 6,
            })}
          >
            <Icon d={ARROW[kind]} color={OFF_TIME} />
          </span>
        )
      )}

      {review.wrong.map((w, i) => (
        <span
          key={i}
          data-testid="review-wrong"
          style={overlay({
            left: offsetX + w.x,
            top: offsetY + w.y,
            transform: "translate(-50%, -50%)",
            fontSize: 10,
            fontWeight: 700,
            lineHeight: 1,
            color: WRONG,
            zIndex: 7,
          })}
        >
          <Icon d={CROSS} color={WRONG} />
          <span
            style={{
              position: "absolute",
              left: "50%",
              bottom: "100%",
              transform: "translateX(-50%)",
              // Readable over staff lines and stems
              textShadow: [-1, 1]
                .flatMap((x) => [-1, 1].map((y) => `${x}px ${y}px 1px ${paper}`))
                .join(),
            }}
          >
            {w.name}
          </span>
        </span>
      ))}

      <SheetDock areaRef={areaRef} below={dockBelow}>
        {(style) => (
          <div
            data-sheet-control
            data-testid="review-toolbar"
            role="toolbar"
            aria-label="Mistakes in the last Test"
            style={{
              ...style,
              ...TOOLBAR,
              width: "max-content",
              boxSizing: "border-box",
              flexWrap: "wrap",
              justifyContent: "center",
            }}
          >
            <Count label="Missed" n={result.missed}>
              <svg width="12" height="12" aria-hidden="true">
                <circle cx="6" cy="6" r="4.5" fill="none" stroke={MISSED} strokeWidth="2" />
              </svg>
            </Count>
            <Count label="Wrong" n={result.wrong}>
              <Icon d={CROSS} color={WRONG} />
            </Count>
            <Count label="Early" n={offTimeCount(result, "early")}>
              <Icon d={ARROW.early} color={OFF_TIME} />
            </Count>
            <Count label="Late" n={offTimeCount(result, "late")}>
              <Icon d={ARROW.late} color={OFF_TIME} />
            </Count>
            <button
              type="button"
              data-testid="review-loop"
              aria-pressed={looping}
              disabled={!weak}
              title={looping ? "Clear loop" : "Loop the bars with the most mistakes"}
              onClick={loop}
              style={{
                height: 32,
                flexShrink: 0,
                marginLeft: 4,
                padding: "0 12px",
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
                fontFamily: "inherit",
                whiteSpace: "nowrap",
                cursor: weak ? "pointer" : "default",
                opacity: weak ? 1 : 0.4,
                border: `1px solid ${looping ? "var(--color-accent)" : "var(--color-border)"}`,
                background: looping ? "var(--color-accent-subtle)" : "transparent",
                color: looping ? "var(--color-accent-text)" : "var(--color-text)",
              }}
            >
              {weak ? `Loop ${barsLabel(weak.from, weak.to)}` : "Loop bars"}
            </button>
            <DoneButton
              testId="review-done"
              title="Hide the mistakes (Esc)"
              onClick={() => setReviewOpen(false)}
            />
          </div>
        )}
      </SheetDock>
    </>
  );
}

const barsLabel = (from: number, to: number) =>
  from === to ? `bar ${from + 1}` : `bars ${from + 1}-${to + 1}`;

/** Above the staff, or above its beat's highest mark when that's higher */
function arrowTop(box: SheetNoteBox, marks: ReviewMark[], staves: StaffBox[]): number {
  const beat = marks.filter(
    (m) => m.kind !== "missed" && m.box.start === box.start && m.box.hand === box.hand
  );
  const y = box.y + box.h / 2;
  const staff = staves
    .filter((s) => box.x >= s.x && box.x < s.x + s.w)
    .sort((a, b) => Math.abs(y - a.y - a.h / 2) - Math.abs(y - b.y - b.h / 2))[0];
  return Math.min(staff?.y ?? y, ...beat.map((m) => m.box.y)) - 6;
}

function Count({ label, n, children }: { label: string; n: number; children: ReactNode }) {
  return (
    <span
      style={{
        display: "flex",
        alignItems: "center",
        gap: 5,
        height: 32,
        padding: "0 7px",
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: "nowrap",
        color: n ? "var(--color-text)" : "var(--color-text-muted)",
      }}
    >
      {children}
      {label} {n}
    </span>
  );
}
