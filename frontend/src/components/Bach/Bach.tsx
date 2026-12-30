import { useEffect, useState } from "react";
import { drawWithPen, stray } from "./penLine";

/** What Bach is doing: awake (start), pleased, listening to a file, asleep (an empty list), thinking (something is in the way) */
export type BachMood = "awake" | "happy" | "listening" | "asleep" | "thinking";

/** His lines stay near black in the dark too: he's a drawing, not a control */
const INK = "#23202b";
const WIG = "#f7f4ee";
const COAT = "#b3a4e4";
const SKIN = "#f6d3bb";
const MOUTH = "#c9727a";

const CURLS: [x: number, y: number, r: number][] = [
  [18, 72, 9],
  [82, 72, 9],
  [16, 56, 10],
  [84, 56, 10],
  [19, 39, 10],
  [81, 39, 10],
];

const BROWS: Record<BachMood, string> = {
  awake: "M33 47l11 2M67 47l-11 2",
  happy: "M33 47q5-4 11-1M67 47q-5-4-11-1",
  listening: "M33 48q5-3 11 0M67 44q-5-4-11-1",
  asleep: "M33 47q5-4 11-1M67 47q-5-4-11-1",
  thinking: "M33 49l11 1M67 43q-5-4-11 0",
};

/** Curves given point by point, which the pen draws the quickest */
const curve = (n: number, at: (t: number) => [x: number, y: number]) =>
  `M${Array.from({ length: n + 1 }, (_, i) =>
    at(i / n)
      .map((v) => v.toFixed(2))
      .join(" ")
  ).join("L")}`;

const circle = (x: number, y: number, r: number) =>
  curve(Math.max(24, Math.round(r * 9)), (t) => [
    x - r * Math.cos(t * Math.PI * 2),
    y - r * Math.sin(t * Math.PI * 2),
  ]) + "z";

/** The hair of a curl, wound up from its rim to its middle; the two sides mirror each other */
const spiral = (x: number, y: number, r: number) =>
  curve(56, (t) => {
    const angle = (x < 50 ? 1 : -1) * t * Math.PI * 3.1 + 1.9;
    const far = r * (0.82 - 0.68 * t);
    return [x + Math.cos(angle) * far, y + Math.sin(angle) * far];
  });

/** A star of four points around (0, 0) */
const star = (s: number) =>
  `M0 ${-s}q${s * 0.18} ${s * 0.82} ${s} ${s}q${-s * 0.82} ${s * 0.18} ${-s} ${s}q${-s * 0.18} ${-s * 0.82} ${-s} ${-s}q${s * 0.82} ${-s * 0.18} ${s} ${-s}z`;
const STARS: [x: number, y: number, size: number][] = [
  [6, 26, 8],
  [95, 18, 10],
  [100, 44, 6],
];
/** Bubbles of a thought, rising from his wig */
const THOUGHTS: [x: number, y: number, r: number][] = [
  [86, 21, 2.2],
  [93, 12, 3.6],
  [103, 0, 5.6],
];
/** Smaller than this, there's no room for stars around him */
const ROOM_FOR_STARS = 80;

/** Now and then, for a moment: true while his eyes are closed */
function useBlink(on: boolean): boolean {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    if (!on || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    const open = () => {
      setClosed(false);
      timer = window.setTimeout(close, 2500 + Math.random() * 4000);
    };
    const close = () => {
      setClosed(true);
      timer = window.setTimeout(open, 120);
    };
    timer = window.setTimeout(close, 2000);
    return () => window.clearTimeout(timer);
  }, [on]);
  return on && closed;
}

/**
 * Bach, drawn with a pen. He moves a little, as his mood has it (.bach in
 * index.css). Sized by `size` or by CSS on `.bach`.
 */
export function Bach({ size, mood = "awake" }: { size?: number; mood?: BachMood }) {
  const blinking = useBlink(mood === "awake" || mood === "thinking");
  // The smaller he is, the thicker the pen; without a size he fills the start screen
  const width = !size ? 1.5 : size < 130 ? 2.4 : 1.8;
  return (
    <svg
      className={`bach bach-${mood}`}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, overflow: "visible" }}
    >
      <g className="bach-body">
        <Pen d="M14 100c1-13 14-18 36-18s35 5 36 18z" fill={COAT} width={width} />
        <Pen d="M41 81l9 15 9-15z" fill="#ffffff" width={width} />
        {CURLS.map(([x, y, r]) => (
          <g key={`${x}-${y}`}>
            <Pen d={circle(x, y, r)} fill={WIG} width={width} />
            <Pen d={spiral(x, y, r)} width={width * 0.8} />
          </g>
        ))}
        <Pen d="M27 30V48c0 28 7 40 23 40s23-12 23-40V30z" fill={SKIN} width={width} />
        {mood === "happy" && (
          <g fill="#f0a79c" opacity="0.7">
            <circle cx="33" cy="67" r="3.6" />
            <circle cx="67" cy="67" r="3.6" />
          </g>
        )}
        <Pen
          d="M19 40C18 16 33 8 50 8s32 8 31 32c-7 4-11 0-14-6-9 6-25 6-34 0-3 6-7 10-14 6z"
          fill={WIG}
          width={width}
        />
        <Pen d="M50 10v18M37 13c-4 5-6 10-6 16M63 13c4 5 6 10 6 16" width={width} />
        <Pen d={BROWS[mood]} width={width * 1.4} />
        <Eyes mood={mood} closed={blinking} width={width} />
        <Pen d="M50 57c-1 5-5 8-3 10 2 1 4 1 5 0" width={width} />
        <Mouth mood={mood} width={width} />
        {mood === "thinking" && (
          // His hand at his chin, a finger along the cheek
          <g className="bach-hand">
            <Pen d="M58 101c-2-7-1-12 2-15l16 3c1 4 1 8 0 12z" fill={COAT} width={width} />
            <Pen
              d="M59 89c-6-1-10-5-9-8 1-2 3-2 5-1l6 2 4-14c1-3 5-2 5 1l-1 11c5 1 8 4 7 10z"
              fill={SKIN}
              width={width}
            />
            <Pen d="M58 85l5 1M69 80l-2 1" width={width} />
          </g>
        )}
      </g>
      {mood === "thinking" && (
        <g>
          {THOUGHTS.map(([x, y, r], i) => (
            <g key={i} transform={`translate(${x} ${y})`}>
              <g className="bach-thought" style={{ animationDelay: `${i * 300}ms` }}>
                <Pen
                  d={circle(0, 0, r)}
                  fill="var(--color-surface)"
                  ink="var(--color-text)"
                  width={width * 0.9}
                  still
                />
              </g>
            </g>
          ))}
        </g>
      )}
      {mood === "asleep" && (
        <g
          fill="var(--color-text)"
          stroke="var(--color-bg)"
          strokeWidth="3"
          strokeLinejoin="round"
          paintOrder="stroke"
          fontFamily="var(--font-title)"
        >
          {/* What moves is drawn around its own (0, 0): Safari gets the middle of
              a text wrong (transform-box). These start at his mouth. */}
          <g transform="translate(56 75)" textAnchor="middle">
            <text className="bach-z" y="4" fontSize="19">
              z
            </text>
            <text className="bach-z" y="3" fontSize="14">
              z
            </text>
          </g>
        </g>
      )}
      {mood === "listening" && (
        <g transform="translate(96 10)" textAnchor="middle">
          <text className="bach-note" y="7" fontSize="20" fill="var(--color-text)">
            ♪
          </text>
        </g>
      )}
      {mood === "happy" && (size ?? 200) >= ROOM_FOR_STARS && (
        <g>
          {STARS.map(([x, y, s], i) => (
            <g key={i} transform={`translate(${x} ${y})`}>
              <g className="bach-star" style={{ animationDelay: `${i * 80}ms` }}>
                <Pen d={star(s)} fill="#f3d98f" width={1.3} still />
              </g>
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}

/** A line of the drawing, or a shape coloured in. `still`: it's drawn around its own (0, 0), apart from the face */
function Pen(props: { d: string; width: number; fill?: string; ink?: string; still?: boolean }) {
  const { shape, ink } = drawWithPen(props.d, props.width, props.still ?? false);
  return (
    <>
      {props.fill && <path d={shape} fill={props.fill} />}
      <path d={ink} fill={props.ink ?? INK} />
    </>
  );
}

function Eyes({ mood, closed, width }: { mood: BachMood; closed: boolean; width: number }) {
  if (closed) return <Pen d="M37 57h6M57 57h6" width={width} />;
  if (mood === "happy") return <Pen d="M35 58q5-7 10 0M55 58q5-7 10 0" width={width} />;
  if (mood === "asleep") return <Pen d="M35 56q5 5 10 0M55 56q5 5 10 0" width={width} />;
  const [dx, dy] = mood === "listening" ? [2.5, -2.5] : mood === "thinking" ? [2.2, -2.8] : [0, 0];
  return (
    <g className="bach-eyes" fill={INK}>
      {[40, 60].map((x) => {
        const [cx, cy] = stray([x + dx, 57 + dy]);
        return <circle key={x} cx={cx} cy={cy} r="2.8" />;
      })}
    </g>
  );
}

function Mouth({ mood, width }: { mood: BachMood; width: number }) {
  if (mood === "happy")
    return <Pen d="M40 71q10 3 20 0q-2 11-10 11t-10-11z" fill={MOUTH} width={width} />;
  if (mood === "asleep") {
    // It opens and closes, so its line is an even one
    const [cx, cy] = stray([51, 76]);
    return (
      <ellipse
        className="bach-mouth"
        cx={cx}
        cy={cy}
        rx="3.4"
        ry="0.7"
        fill={MOUTH}
        stroke={INK}
        strokeWidth={width}
      />
    );
  }
  if (mood === "thinking") return <Pen d="M43 75q5-2 10 1" width={width} />;
  return <Pen d={mood === "listening" ? "M45 75q5 1 9-1" : "M42 75c5 4 12 3 17-2"} width={width} />;
}
