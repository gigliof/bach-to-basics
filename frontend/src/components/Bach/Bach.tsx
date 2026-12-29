import { useEffect, useState } from "react";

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
  const pen = {
    stroke: INK,
    strokeWidth: width,
    strokeLinejoin: "round",
    strokeLinecap: "round",
  } as const;
  return (
    <svg
      className={`bach bach-${mood}`}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, overflow: "visible" }}
    >
      <g className="bach-body" fill="none" {...pen}>
        <path d="M14 100c1-13 14-18 36-18s35 5 36 18z" fill={COAT} />
        <path d="M41 81l9 15 9-15z" fill="#ffffff" />
        {CURLS.map(([x, y, r]) => (
          <g key={`${x}-${y}`}>
            <circle cx={x} cy={y} r={r} fill={WIG} />
            <path
              d={`M${x - r * 0.45} ${y + r * 0.1}a${r * 0.45} ${r * 0.45} 0 1 1 ${r * 0.5} ${r * 0.42}`}
            />
          </g>
        ))}
        <path d="M27 30V48c0 28 7 40 23 40s23-12 23-40V30z" fill={SKIN} />
        {mood === "happy" && (
          <g fill="#f0a79c" opacity="0.7" stroke="none">
            <circle cx="33" cy="67" r="3.6" />
            <circle cx="67" cy="67" r="3.6" />
          </g>
        )}
        <path
          d="M19 40C18 16 33 8 50 8s32 8 31 32c-7 4-11 0-14-6-9 6-25 6-34 0-3 6-7 10-14 6z"
          fill={WIG}
        />
        <path d="M50 10v18M37 13c-4 5-6 10-6 16M63 13c4 5 6 10 6 16" />
        <path d={BROWS[mood]} strokeWidth={width * 1.4} />
        <Eyes mood={mood} closed={blinking} />
        <path d="M50 57c-1 5-5 8-3 10 2 1 4 1 5 0" />
        <Mouth mood={mood} />
        {mood === "thinking" && (
          // His hand at his chin, a finger along the cheek
          <g className="bach-hand">
            <path d="M58 101c-2-7-1-12 2-15l16 3c1 4 1 8 0 12z" fill={COAT} />
            <path
              d="M59 89c-6-1-10-5-9-8 1-2 3-2 5-1l6 2 4-14c1-3 5-2 5 1l-1 11c5 1 8 4 7 10z"
              fill={SKIN}
            />
            <path d="M58 85l5 1M69 80l-2 1" />
          </g>
        )}
      </g>
      {mood === "thinking" && (
        <g fill="var(--color-surface)" stroke="var(--color-text)" strokeWidth={width * 0.9}>
          {THOUGHTS.map(([x, y, r], i) => (
            <g key={i} transform={`translate(${x} ${y})`}>
              <circle className="bach-thought" r={r} style={{ animationDelay: `${i * 300}ms` }} />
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
        <g fill="#f3d98f" stroke={INK} strokeWidth="1.3" strokeLinejoin="round">
          {STARS.map(([x, y, s], i) => (
            <g key={i} transform={`translate(${x} ${y})`}>
              <path className="bach-star" d={star(s)} style={{ animationDelay: `${i * 80}ms` }} />
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}

function Eyes({ mood, closed }: { mood: BachMood; closed: boolean }) {
  if (closed) return <path d="M37 57h6M57 57h6" />;
  if (mood === "happy") return <path d="M35 58q5-7 10 0M55 58q5-7 10 0" />;
  if (mood === "asleep") return <path d="M35 56q5 5 10 0M55 56q5 5 10 0" />;
  const [dx, dy] = mood === "listening" ? [2.5, -2.5] : mood === "thinking" ? [2.2, -2.8] : [0, 0];
  return (
    <g className="bach-eyes" fill={INK} stroke="none">
      <circle cx={40 + dx} cy={57 + dy} r="2.8" />
      <circle cx={60 + dx} cy={57 + dy} r="2.8" />
    </g>
  );
}

function Mouth({ mood }: { mood: BachMood }) {
  if (mood === "happy") return <path d="M40 71q10 3 20 0q-2 11-10 11t-10-11z" fill={MOUTH} />;
  if (mood === "asleep")
    return <ellipse className="bach-mouth" cx="51" cy="76" rx="3.4" ry="0.7" fill={MOUTH} />;
  if (mood === "thinking") return <path d="M43 75q5-2 10 1" />;
  return <path d={mood === "listening" ? "M45 75q5 1 9-1" : "M42 75c5 4 12 3 17-2"} />;
}
