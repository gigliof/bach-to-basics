/** A rhythm on one line, and under it where each note of the answer fell */
import type { Beat, Rhythm, Tap } from "../../utils/earTraining";
import { STAFF_WIDTH, SPACE, glyphStyle, lineStyle } from "./staffStyle";

const LINE_Y = 72;
const TAPS_Y = 112;
const HEIGHT = 144; // as tall as a staff
const FIRST_X = 64;
const BEAT = 66;
/** Added at each bar line */
const BAR_GAP = 16;
/** Of a notehead */
const HEAD = 14;
const STEM = 3.5 * SPACE;

// Bravura's glyphs (SMuFL)
const HALF = "\uE0A3";
const BLACK = "\uE0A4";
const DOT = "\uE1E7";
const FLAG = "\uE240";
const REST = "\uE4E5";
const digit = (n: number) => String.fromCodePoint(0xe080 + n);

export function RhythmStaff({
  rhythm,
  shown,
  taps,
}: {
  rhythm: Rhythm | null;
  /** Written out; otherwise only its bars, to be found by ear */
  shown: boolean;
  taps: Tap[];
}) {
  const perBar = rhythm?.beatsPerBar ?? 4;
  const total = perBar * (rhythm?.bars ?? 1);
  const x = (at: number) =>
    FIRST_X + at * BEAT + Math.min(Math.max(Math.floor(at / perBar), 0), total / perBar) * BAR_GAP;
  const width = Math.max(STAFF_WIDTH, x(total) - BAR_GAP + 12);
  const bars = Array.from({ length: total / perBar }, (_, i) => (i + 1) * perBar);
  const color = "var(--color-text)";
  return (
    <svg
      role="img"
      aria-label={shown ? "The rhythm, and your notes under it" : "An empty line for the rhythm"}
      viewBox={`0 0 ${width} ${HEIGHT}`}
      style={{
        display: "block",
        width: "100%",
        maxWidth: (width * 340) / STAFF_WIDTH,
        margin: "0 auto",
      }}
    >
      <line x1={1} x2={width - 1} y1={LINE_Y} y2={LINE_Y} {...lineStyle} />
      {rhythm && (
        <g fill={color} style={glyphStyle}>
          <text x={16} y={LINE_Y - SPACE - 1}>
            {digit(perBar)}
          </text>
          <text x={16} y={LINE_Y + SPACE + 1}>
            {digit(4)}
          </text>
        </g>
      )}
      {bars.map((b) => {
        const at = b === total ? width - 1 : x(b) - 12;
        return (
          <line
            key={b}
            x1={at}
            x2={at}
            y1={LINE_Y - 2 * SPACE}
            y2={LINE_Y + 2 * SPACE}
            {...lineStyle}
          />
        );
      })}
      {shown &&
        rhythm &&
        beamGroups(rhythm.beats).map((group) => (
          <Group key={group[0]!.at} notes={group} x={x} color={color} />
        ))}
      {taps.map((t, i) => (
        <circle
          key={i}
          data-testid="ear-tap"
          // Far too early or late is still drawn
          cx={Math.min(Math.max(x(t.at) + HEAD / 2, 8), width - 8)}
          cy={TAPS_Y}
          r={5}
          fill={t.off ? "var(--color-danger-text)" : "var(--color-success-text)"}
        >
          <title>{t.off ?? "in time"}</title>
        </circle>
      ))}
    </svg>
  );
}

/** Eighths and sixteenths of the same beat go under one beam */
function beamGroups(beats: Beat[]): Beat[][] {
  const groups: Beat[][] = [];
  for (const b of beats) {
    const last = groups[groups.length - 1]?.[0];
    const joins =
      last &&
      [last, b].every((n) => !n.rest && n.length < 1) &&
      Math.floor(last.at) === Math.floor(b.at);
    if (joins) groups[groups.length - 1]!.push(b);
    else groups.push([b]);
  }
  return groups;
}

function Group({ notes, x, color }: { notes: Beat[]; x: (at: number) => number; color: string }) {
  const stemX = (n: Beat) => x(n.at) + HEAD - 0.8;
  const top = LINE_Y - STEM;
  const beamed = notes.length > 1;
  const sixteenths = notes.filter((n) => n.length === 0.25);
  if (notes[0]!.rest)
    return (
      <text x={x(notes[0]!.at) + 4} y={LINE_Y} fill={color} style={glyphStyle}>
        {REST}
      </text>
    );
  return (
    <g fill={color}>
      {notes.map((n) => (
        <g key={n.at} style={glyphStyle}>
          <text x={x(n.at)} y={LINE_Y}>
            {n.length === 2 ? HALF : BLACK}
          </text>
          <rect x={stemX(n) - 0.7} y={top} width={1.5} height={STEM - 2} />
          {n.length === 1.5 && (
            <text x={x(n.at) + HEAD + 5} y={LINE_Y - SPACE / 2}>
              {DOT}
            </text>
          )}
          {!beamed && n.length === 0.5 && (
            <text x={stemX(n) - 0.7} y={top}>
              {FLAG}
            </text>
          )}
        </g>
      ))}
      {beamed && <Beam from={stemX(notes[0]!)} to={stemX(notes[notes.length - 1]!)} y={top} />}
      {sixteenths.length > 1 && (
        <Beam
          from={stemX(sixteenths[0]!)}
          to={stemX(sixteenths[sixteenths.length - 1]!)}
          y={top + 9}
        />
      )}
    </g>
  );
}

const Beam = ({ from, to, y }: { from: number; to: number; y: number }) => (
  <rect x={from - 0.7} y={y} width={to - from + 1.5} height={6} />
);
