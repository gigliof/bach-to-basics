/** A staff with a few notes on it, for the exercises that ask for them */
import type { Clef } from "../../utils/noteReading";
import { LETTERS, type Pitch } from "../../utils/musicTheory";
import { NOTE_X, SPACE, STAFF_WIDTH, glyphStyle, lineStyle } from "./staffStyle";

/** Room for three ledger lines */
const PAD = 4 * SPACE;
/** Between the two staves */
const GAP = 7 * SPACE;

/** Staff position counted in steps from C0 */
const stepOf = (p: Pitch) => p.octave * 7 + LETTERS.indexOf(p.step);
/** The bottom line of each staff: E4 and G2 */
const BOTTOM = { treble: 30, bass: 18 };

// Bravura's glyphs (SMuFL); its em is the height of the staff
const GLYPH = { treble: "\uE050", bass: "\uE062", note: "\uE0A2", sharp: "\uE262", flat: "\uE260" };

export interface StaffNote {
  clef: Clef;
  /** null: a question mark, for one still to find */
  pitch: Pitch | null;
  color: string;
  /** NOTE_X unless there are more */
  x?: number;
  /** Moves its sharp or flat out of the way of another note's */
  accidentalShift?: number;
}

export function Staff({
  clefs,
  notes,
  label,
  width = STAFF_WIDTH,
}: {
  clefs: Clef[];
  notes: StaffNote[];
  /** For screen readers */
  label: string;
  width?: number;
}) {
  const topOf = (i: number) => PAD + i * (4 * SPACE + GAP);
  const height = topOf(clefs.length - 1) + 4 * SPACE + PAD;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${width} ${height}`}
      style={{
        display: "block",
        width: "100%",
        maxWidth: (width * 340) / STAFF_WIDTH,
        margin: "0 auto",
      }}
    >
      {clefs.map((clef, i) => (
        <g key={clef}>
          {[0, 1, 2, 3, 4].map((l) => (
            <line
              key={l}
              x1={1}
              x2={width - 1}
              y1={topOf(i) + l * SPACE}
              y2={topOf(i) + l * SPACE}
              {...lineStyle}
            />
          ))}
          {/* Each clef sits on the line it names: G4 and F3 */}
          <text
            x={12}
            y={topOf(i) + (clef === "treble" ? 3 : 1) * SPACE}
            fill="var(--color-text)"
            style={glyphStyle}
          >
            {GLYPH[clef]}
          </text>
        </g>
      ))}
      {clefs.length > 1 && (
        <line x1={1} x2={1} y1={topOf(0)} y2={topOf(1) + 4 * SPACE} {...lineStyle} />
      )}
      {notes.map((note, i) => (
        <Note key={i} note={note} bottom={topOf(clefs.indexOf(note.clef)) + 4 * SPACE} />
      ))}
    </svg>
  );
}

function Note({ note, bottom }: { note: StaffNote; bottom: number }) {
  const { pitch, color, x = NOTE_X, accidentalShift = 0 } = note;
  if (!pitch)
    return (
      <text
        x={x + 10}
        y={bottom - 2 * SPACE + 8}
        textAnchor="middle"
        fontSize={24}
        fontWeight={600}
        fill={color}
      >
        ?
      </text>
    );
  const step = stepOf(pitch) - BOTTOM[note.clef];
  const y = bottom - (step * SPACE) / 2;
  // Lines the staff doesn't have: every other step below 0 and above 8
  const ledgers: number[] = [];
  for (let s = -2; s >= step; s -= 2) ledgers.push(s);
  for (let s = 10; s <= step; s += 2) ledgers.push(s);
  return (
    <g data-testid="reading-note">
      {ledgers.map((s) => (
        <line
          key={s}
          x1={x - 6}
          x2={x + 26}
          y1={bottom - (s * SPACE) / 2}
          y2={bottom - (s * SPACE) / 2}
          {...lineStyle}
        />
      ))}
      <g fill={color} style={glyphStyle}>
        {pitch.alter !== 0 && (
          <text x={x - 20 - accidentalShift} y={y}>
            {pitch.alter > 0 ? GLYPH.sharp : GLYPH.flat}
          </text>
        )}
        <text x={x} y={y}>
          {GLYPH.note}
        </text>
      </g>
    </g>
  );
}
