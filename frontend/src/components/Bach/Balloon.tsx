import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { balloonPaths, type Tail } from "./balloonPath";

/** The width up to which Bach stands above the balloon (see .start-scene) */
const NARROW = "(max-width: 700px) and (orientation: portrait)";

/** What Bach says: a hand-drawn balloon around its contents, whatever their size */
export function Balloon({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const mask = `balloon${useId().replace(/\W/g, "")}`;
  const [box, setBox] = useState<{ width: number; height: number; tail: Tail } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const narrow = window.matchMedia(NARROW);
    const measure = () =>
      setBox({
        width: el.offsetWidth,
        height: el.offsetHeight,
        tail: narrow.matches ? "up" : "left",
      });
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    narrow.addEventListener("change", measure);
    return () => {
      sizes.disconnect();
      narrow.removeEventListener("change", measure);
    };
  }, []);
  const paths = useMemo(() => box && balloonPaths(box.width, box.height, box.tail), [box]);
  return (
    <div ref={ref} className="start-balloon">
      {paths && (
        <svg
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            overflow: "visible",
          }}
        >
          {/* A wide line along the outline uncovers the ink as it grows */}
          <mask id={mask} maskUnits="userSpaceOnUse" x="-100" y="-80" width="1000" height="1200">
            <path
              className="balloon-pen"
              pathLength={1}
              d={paths.paper}
              fill="none"
              stroke="#ffffff"
              strokeWidth={24}
            />
          </mask>
          <path className="balloon-paper" d={paths.paper} fill="var(--color-balloon)" />
          <path d={paths.ink} fill="var(--color-line)" mask={`url(#${mask})`} />
        </svg>
      )}
      <div className="balloon-words">{children}</div>
    </div>
  );
}
