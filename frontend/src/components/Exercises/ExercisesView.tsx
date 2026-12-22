/**
 * Exercises: scales and arpeggios by level, made by the app
 * (utils/exercises.ts). Opening one takes it to Practice like any song, with
 * its fingering, so Wait mode, Test Mode and the hands work with it.
 *
 * A mode like Library: full screen under the header, Escape goes back to
 * Practice.
 */
import { useEffect, useState } from "react";
import { useAppStore } from "../../store/useAppStore";
import { relativeDay, type SongEntry } from "../../store/library";
import { bestForSong } from "../../utils/bestScores";
import {
  EXERCISE_LEVELS,
  exerciseId,
  exerciseName,
  fingerSummary,
  keyFifths,
  levelExercises,
  type ExerciseHands,
  type ExerciseSpec,
  type MinorForm,
  type Octaves,
} from "../../utils/exercises";
import { Pill } from "../Library/LibraryView";

interface Choices {
  /** Index in EXERCISE_LEVELS */
  level: number;
  octaves: Octaves;
  hands: ExerciseHands;
  minorForm: MinorForm;
}

const STORAGE_KEY = "b2b-exercises";
const DEFAULT_CHOICES: Choices = { level: 0, octaves: 1, hands: "right", minorForm: "harmonic" };

// The group is named "Grade", so its choices are just the numbers
const LEVELS = EXERCISE_LEVELS.map((l, i) => ({ value: i, label: l.label.replace("Grade ", "") }));
const OCTAVES: { value: Octaves; label: string }[] = [
  { value: 1, label: "1" },
  { value: 2, label: "2" },
  { value: 3, label: "3" },
];
const HANDS: { value: ExerciseHands; label: string }[] = [
  { value: "right", label: "Right" },
  { value: "left", label: "Left" },
  { value: "both", label: "Both" },
];
const MINOR_FORMS: { value: MinorForm; label: string }[] = [
  { value: "harmonic", label: "Harmonic" },
  { value: "melodic", label: "Melodic" },
  { value: "natural", label: "Natural" },
];

/** What was chosen last time; anything unknown falls back to the default */
function loadChoices(): Choices {
  try {
    const c = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Choices>;
    const pick = <T,>(options: { value: T }[], value: unknown, fallback: T): T =>
      options.find((o) => o.value === value)?.value ?? fallback;
    return {
      level: pick(LEVELS, c.level, DEFAULT_CHOICES.level),
      octaves: pick(OCTAVES, c.octaves, DEFAULT_CHOICES.octaves),
      hands: pick(HANDS, c.hands, DEFAULT_CHOICES.hands),
      minorForm: pick(MINOR_FORMS, c.minorForm, DEFAULT_CHOICES.minorForm),
    };
  } catch {
    return DEFAULT_CHOICES;
  }
}

export function ExercisesView() {
  const { library, setAppMode, openExercise, document: openDoc } = useAppStore();
  const [choices, setChoices] = useState(loadChoices);
  const choose = (patch: Partial<Choices>) => {
    const next = { ...choices, ...patch };
    setChoices(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable: just not remembered */
    }
  };

  // Escape goes back to Practice
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAppMode("practice");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setAppMode]);

  const { scales, arpeggios } = levelExercises(EXERCISE_LEVELS[choices.level], choices);
  const entries = new Map(library.map((e) => [e.id, e]));

  return (
    <div
      data-testid="exercises"
      style={{
        position: "fixed",
        top: 44, // under the header
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 50,
        overflowY: "auto",
        background:
          "radial-gradient(ellipse at 50% 0%, color-mix(in srgb, var(--color-accent) 6%, transparent) 0%, transparent 60%), var(--color-notes-bg)",
      }}
    >
      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "20px 20px 40px" }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "8px 16px",
            marginBottom: 16,
          }}
        >
          <PillGroup
            label="Grade"
            options={LEVELS}
            value={choices.level}
            // Each level has its usual length; it can be changed after
            onChange={(level) => choose({ level, octaves: EXERCISE_LEVELS[level].octaves })}
          />
          <PillGroup
            label="Hands"
            options={HANDS}
            value={choices.hands}
            onChange={(hands) => choose({ hands })}
          />
          <PillGroup
            label="Octaves"
            options={OCTAVES}
            value={choices.octaves}
            onChange={(octaves) => choose({ octaves })}
          />
          <PillGroup
            label="Minor scales"
            options={MINOR_FORMS}
            value={choices.minorForm}
            onChange={(minorForm) => choose({ minorForm })}
          />
        </div>

        {(
          [
            ["Scales", scales],
            ["Arpeggios", arpeggios],
          ] as const
        ).map(([heading, specs]) => (
          <section key={heading} style={{ marginBottom: 20 }}>
            <h2
              style={{
                fontSize: 13,
                fontWeight: 600,
                color: "var(--color-text)",
                marginBottom: 8,
              }}
            >
              {heading}
            </h2>
            <div
              role="list"
              aria-label={heading}
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))",
                gap: 12,
              }}
            >
              {specs.map((spec) => {
                const id = exerciseId(spec);
                const isOpen = openDoc?.id === id;
                return (
                  <ExerciseCard
                    key={id}
                    spec={spec}
                    entry={entries.get(id) ?? null}
                    isOpen={isOpen}
                    onOpen={() => (isOpen ? setAppMode("practice") : void openExercise(spec))}
                  />
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function signatureLabel(spec: ExerciseSpec): string {
  if (spec.kind === "chromatic") return "Every key, black and white";
  const n = keyFifths(spec.tonic, spec.mode);
  if (n === 0) return "No sharps or flats";
  const sign = n > 0 ? "sharp" : "flat";
  return `${Math.abs(n)} ${sign}${Math.abs(n) === 1 ? "" : "s"}`;
}

function ExerciseCard({
  spec,
  entry,
  isOpen,
  onOpen,
}: {
  spec: ExerciseSpec;
  /** There once it has been opened */
  entry: SongEntry | null;
  isOpen: boolean;
  onOpen: () => void;
}) {
  const [hover, setHover] = useState(false);
  const best = entry && bestForSong(entry.fingerprint);
  const hands = spec.hands === "both" ? (["right", "left"] as const) : [spec.hands];

  return (
    <div role="listitem" style={{ display: "flex" }}>
      <button
        data-testid="exercise-card"
        onClick={onOpen}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "stretch",
          gap: 4,
          padding: "12px 14px",
          fontFamily: "inherit",
          textAlign: "left",
          background: "var(--color-surface)",
          border: `1px solid ${isOpen ? "var(--color-accent)" : hover ? "var(--color-accent-subtle-border)" : "var(--color-border)"}`,
          borderRadius: 12,
          boxShadow: hover
            ? "0 4px 16px color-mix(in srgb, var(--color-accent) 12%, transparent)"
            : "none",
          cursor: "pointer",
          transition: "border-color 0.12s, box-shadow 0.12s",
        }}
      >
        <span
          style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3, color: "var(--color-text)" }}
        >
          {exerciseName(spec)}
        </span>
        <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>
          {signatureLabel(spec)}
        </span>
        {/* The fingers of the first octave, going up */}
        {hands.map((hand) => (
          <span
            key={hand}
            title={`${hand === "right" ? "Right" : "Left"} hand fingers, one octave up`}
            style={{ display: "flex", gap: 8, fontSize: 12, color: "var(--color-text-muted)" }}
          >
            <span style={{ width: 32 }}>{hand === "right" ? "Right" : "Left"}</span>
            <span style={{ color: "var(--color-text)", fontVariantNumeric: "tabular-nums" }}>
              {fingerSummary(spec, hand)}
            </span>
          </span>
        ))}
        {/* Bottom row: best score, when; its height is kept before there's any */}
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            marginTop: "auto",
            paddingTop: 4,
            minHeight: 26,
          }}
        >
          {isOpen && <Pill tone="accent">Open</Pill>}
          {best && (
            <Pill tone="muted" title={`Best Test Mode score, at ${best.tempoPct}% tempo`}>
              Best {best.score}%
            </Pill>
          )}
          <span
            style={{
              marginLeft: "auto",
              fontSize: 11,
              color: "var(--color-text-muted)",
              whiteSpace: "nowrap",
            }}
          >
            {entry?.playedAt ? `Played ${relativeDay(entry.playedAt)}` : "Not played yet"}
          </span>
        </span>
      </button>
    </div>
  );
}

/** A named row of choices, like the Library's "Sort by" */
function PillGroup<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span aria-hidden="true" style={{ fontSize: 12, color: "var(--color-text-muted)" }}>
        {label}
      </span>
      <div
        role="group"
        aria-label={label}
        style={{
          display: "flex",
          padding: 3,
          background: "var(--color-surface-2)",
          border: "1px solid var(--color-border)",
          borderRadius: 999,
        }}
      >
        {options.map((o) => {
          const active = o.value === value;
          return (
            <button
              key={o.value}
              onClick={() => onChange(o.value)}
              aria-pressed={active}
              className="font-semibold touch-hit hit-seg"
              style={{
                padding: "4px 12px",
                fontSize: 12,
                borderRadius: 999,
                border: "none",
                background: active ? "var(--color-accent)" : "transparent",
                color: active ? "var(--color-on-accent)" : "var(--color-text-muted)",
                cursor: "pointer",
                fontFamily: "inherit",
                whiteSpace: "nowrap",
              }}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
