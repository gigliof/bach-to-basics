/**
 * The sheet a page at a time (utils/sheetPages.ts). The sheet itself stays whole:
 * its area shows one page of it, and what's left of the next line is covered.
 * The next page's first lines, waiting above the line being played, are a copy.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import bus from "../../engine/EventBus";
import { syncEngine } from "../../engine/SyncEngine";
import { useAppStore } from "../../store/useAppStore";
import { secondsToAtTick, type SheetBarBox } from "../../utils/sheetEditing";
import {
  barPlayedAt,
  pagesOf,
  playedBars,
  viewAt,
  type SheetLine,
  type SheetPage,
  type SheetTurn,
  type SheetView,
} from "../../utils/sheetPages";
import { SheetDock, ToolButton } from "./SheetToolbar";
import { TOOLBAR, iconProps } from "./sheetToolbarStyle";

const SWIPE = 50;
/** Names on the noteheads reach this far into the line above */
const OVERHANG = 3;

export function SheetPages({
  turn,
  lines,
  bars,
  drawn,
  surfaceRef,
  hostRef,
  areaRef,
  offsetY,
  paper,
  onPaged,
}: {
  turn: Exclude<SheetTurn, "scroll">;
  lines: SheetLine[];
  bars: SheetBarBox[];
  /** Changes whenever the score is drawn again */
  drawn: unknown;
  surfaceRef: RefObject<HTMLElement | null>;
  hostRef: RefObject<HTMLElement | null>;
  areaRef: RefObject<HTMLElement | null>;
  offsetY: number;
  paper: string;
  /** Whether it's in pages: not when a line of music is taller than the area */
  onPaged: (paged: boolean) => void;
}) {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const update = () => setHeight(area.clientHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(area);
    return () => ro.disconnect();
  }, [areaRef]);

  const pages = useMemo(() => pagesOf(lines, height, -offsetY), [lines, height, offsetY]);
  const played = useMemo(() => playedBars(bars, lines), [bars, lines]);
  const paged = !!pages;
  useLayoutEffect(() => {
    onPaged(paged);
    return () => onPaged(false);
  }, [paged, onPaged]);

  const [view, setView] = useState<SheetView>({ page: 0 });
  /** Turned by hand: stays until the music gets to another line, or is started */
  const [byHand, setByHand] = useState<number | null>(null);
  const lineRef = useRef(-1);

  useEffect(() => {
    if (!pages) return;
    const follow = ({ seconds }: { seconds: number }) => {
      const doc = useAppStore.getState().document;
      if (!doc) return;
      const tick = secondsToAtTick(seconds, doc.tempoMap ?? [], doc.ppq ?? 480);
      const to = viewAt(played, lines, pages, turn, tick);
      setView((from) =>
        from.page === to.page &&
        from.peek?.page === to.peek?.page &&
        from.peek?.last === to.peek?.last &&
        from.peek?.line === to.peek?.line
          ? from
          : to
      );
      const line = played[barPlayedAt(played, tick)]?.line ?? -1;
      if (line !== lineRef.current) setByHand(null);
      lineRef.current = line;
    };
    lineRef.current = -1; // other pages now: back to the one with the music
    follow({ seconds: syncEngine.state.currentSeconds });
    bus.on("transport:tick", follow);
    const started = useAppStore.subscribe((s, before) => {
      if (s.status === "playing" && before.status !== "playing") setByHand(null);
    });
    return () => {
      bus.off("transport:tick", follow);
      started();
    };
  }, [pages, played, lines, turn]);

  const count = pages?.length ?? 0;
  const shown = Math.min(byHand ?? view.page, Math.max(0, count - 1));
  const page: SheetPage | undefined = pages?.[shown];
  const peek = byHand === null && view.page === shown ? view.peek : undefined;
  const ahead = peek && pages?.[peek.page];

  const turnBy = useCallback(
    (by: 1 | -1) => setByHand(Math.max(0, Math.min(count - 1, shown + by))),
    [count, shown]
  );

  useLayoutEffect(() => {
    if (page) areaRef.current?.scrollTo({ top: page.top + offsetY, behavior: "instant" });
  }, [page, areaRef, offsetY]);

  // A finger's swipe, the wheel, the keys of a page-turning pedal, the piano's left pedal
  useEffect(() => {
    const area = areaRef.current;
    if (!area || !paged) return;
    let start: { x: number; y: number } | null = null;
    const control = (e: Event) =>
      (e.target as Element | null)?.closest?.("[data-sheet-control]:not([data-sheet-peek])");
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0]!;
      const pencil = (t as Touch & { touchType?: string }).touchType === "stylus";
      start =
        e.touches.length === 1 && !pencil && !control(e) ? { x: t.clientX, y: t.clientY } : null;
    };
    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.changedTouches[0]!.clientX - start.x;
      const dy = e.changedTouches[0]!.clientY - start.y;
      start = null;
      const by = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      if (Math.abs(by) >= SWIPE) turnBy(by < 0 ? 1 : -1);
    };
    let wheeled = -Infinity;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) < 4) return;
      // One turn for a whole push of a trackpad, which goes on sending events
      const now = performance.now();
      const fresh = now - wheeled > 180;
      wheeled = now;
      if (fresh) turnBy(e.deltaY > 0 ? 1 : -1);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "PageDown" && e.key !== "PageUp") return;
      const s = useAppStore.getState();
      if (s.appMode !== "practice" || (e.target as Element).closest?.("input, textarea, select"))
        return;
      e.preventDefault();
      turnBy(e.key === "PageDown" ? 1 : -1);
    };
    const onPedal = ({ down }: { down: boolean }) => {
      const { status, settings, appMode } = useAppStore.getState();
      // While the app plays, the pages follow, and the pedal is for the music
      if (!down || !settings.pedalTurnsPage || appMode !== "practice") return;
      if (status !== "playing" && status !== "waiting") turnBy(1);
    };
    area.addEventListener("touchstart", onStart, { passive: true });
    area.addEventListener("touchend", onEnd);
    area.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("keydown", onKey);
    bus.on("input:soft", onPedal);
    return () => {
      area.removeEventListener("touchstart", onStart);
      area.removeEventListener("touchend", onEnd);
      area.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      bus.off("input:soft", onPedal);
    };
  }, [areaRef, paged, turnBy]);

  // The copy of the lines ahead
  const copyRef = useRef<HTMLDivElement>(null);
  const from = ahead?.top;
  const to = peek && lines[peek.last]?.bottom;
  useLayoutEffect(() => {
    const copy = copyRef.current;
    const [surface, host] = [surfaceRef.current, hostRef.current];
    if (!copy || !surface || !host || from === undefined || to === undefined) return;
    copy.replaceChildren(...copyOf(surface, host, from, to));
    return () => copy.replaceChildren();
  }, [from, to, drawn, surfaceRef, hostRef]);

  if (!pages || !page) return null;
  const top = page.top + offsetY;
  const stripHeight = peek ? lines[peek.line]!.top - page.top - 2 : 0;
  return (
    <>
      {/* The line that doesn't fit on this page */}
      <div
        data-sheet-pages
        data-sheet-control
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: page.bottom + offsetY - OVERHANG,
          height: Math.max(0, page.top + height - page.bottom + OVERHANG),
          background: paper,
          zIndex: 20,
        }}
      />
      {ahead && to !== undefined && (
        <div
          data-sheet-pages
          data-sheet-peek
          data-sheet-control
          data-testid="sheet-peek"
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top,
            height: stripHeight,
            background: paper,
            borderBottom: "2px dashed color-mix(in srgb, var(--color-line) 45%, transparent)",
            zIndex: 20,
          }}
        >
          <div
            style={{
              position: "relative",
              height: to - ahead.top - OVERHANG,
              overflow: "hidden",
              pointerEvents: "none",
            }}
          >
            <div
              ref={copyRef}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: -ahead.top - offsetY,
                padding: "8px 16px",
              }}
            />
          </div>
        </div>
      )}
      {count > 1 && (
        <SheetDock areaRef={areaRef} below={false} corner>
          {(style) => (
            <div
              data-sheet-pages
              data-sheet-control
              data-testid="sheet-pages"
              role="toolbar"
              aria-label="Pages"
              style={{ ...style, ...TOOLBAR, gap: 0, padding: 2, borderRadius: 10 }}
            >
              <ToolButton
                label="Previous page (Page Up)"
                disabled={shown === 0}
                onClick={() => turnBy(-1)}
              >
                <Arrow d="M15 5l-7 7 7 7" />
              </ToolButton>
              <span
                style={{
                  minWidth: 44,
                  textAlign: "center",
                  fontSize: 13,
                  whiteSpace: "nowrap",
                  color: "var(--color-text)",
                }}
              >
                {shown + 1} / {count}
              </span>
              <ToolButton
                label="Next page (Page Down)"
                disabled={shown === count - 1}
                onClick={() => turnBy(1)}
              >
                <Arrow d="M9 5l7 7-7 7" />
              </ToolButton>
            </div>
          )}
        </SheetDock>
      )}
    </>
  );
}

const Arrow = ({ d }: { d: string }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" {...iconProps}>
    <path d={d} />
  </svg>
);

/** The score between two heights, with what's written over it (names, drawings) */
function copyOf(surface: HTMLElement, host: HTMLElement, from: number, to: number): Node[] {
  return [...surface.children].flatMap((child) => {
    if (child !== host) {
      if (child.matches("[data-sheet-pages], [role=toolbar]")) return [];
      const copy = child.cloneNode(true) as Element;
      copy.querySelectorAll("[role=toolbar]").forEach((bar) => bar.remove());
      return [copy];
    }
    // alphaTab draws each line of music on its own: only the ones shown
    const score = host.querySelector<HTMLElement>(".at-surface");
    if (!score) return [];
    const copy = host.cloneNode(false) as HTMLElement;
    const sheet = score.cloneNode(false) as HTMLElement;
    for (const part of score.children as HTMLCollectionOf<HTMLElement>) {
      const top = part.offsetTop;
      if (part.classList.contains("at-cursors")) continue;
      if (top < to && top + part.offsetHeight > from) sheet.append(part.cloneNode(true));
    }
    copy.append(sheet);
    return [copy];
  });
}
