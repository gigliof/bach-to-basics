/**
 * Exercises, by level: today's routine (Today.tsx), the course (Course.tsx), scales, arpeggios, chords
 * and finger patterns made by the app (utils/exercises.ts), studies by the composers who
 * taught with them (utils/studies.ts), pieces to play at sight
 * (utils/sightReading.ts), note reading cards (NoteReading.tsx) and ear
 * training (EarTraining.tsx). Opening an exercise, a study or a piece takes it
 * to Practice like any song, so Wait mode, Test Mode and the hands work with
 * it; the cards and the ear stay here.
 *
 * A mode like Library: full screen under the header, Escape goes back to
 * Practice.
 */
import { useEffect, useState } from "react";
import { useAppState } from "../../store/useAppStore";
import { relativeDay, type SongEntry } from "../../store/library";
import { bestForSong } from "../../utils/bestScores";
import {
  EXERCISE_LEVELS,
  exerciseName,
  fingerSummary,
  keyFifths,
  keyLabel,
  keyPatterns,
  levelChords,
  levelExercises,
  type ExerciseHands,
  type ExerciseSpec,
  type MinorForm,
  type Octaves,
} from "../../utils/exercises";
import { nextPiece, useSkipped } from "../../store/nextPiece";
import { activeStep, stepState, useCourse } from "../../store/course";
import { DEFAULT_LENGTH, useRoutine } from "../../store/routine";
import { COURSE, unitToDo } from "../../utils/course";
import { activeEar, type RoutineLength } from "../../utils/routine";
import { EAR_KINDS, type EarKind } from "../../utils/earTraining";
import type { ClefChoice } from "../../utils/noteReading";
import {
  practiceId,
  sightFromId,
  sightSummary,
  type PracticeSpec,
  type SightSpec,
} from "../../utils/sightReading";
import { STUDY_LEVELS, levelStudies, studyId, studySummary, type Study } from "../../utils/studies";
import type { Mode } from "../../utils/musicTheory";
import { DialogButton } from "../Dialog/Dialog";
import { Pill } from "../Library/LibraryView";
import { ChoiceMenu } from "./ChoiceMenu";
import { Course } from "./Course";
import { EarTraining } from "./EarTraining";
import { NoteReading } from "./NoteReading";
import { PillGroup } from "./PillGroup";
import { ROUTINE_BAR_HEIGHT } from "./routineBarHeight";
import { Today } from "./Today";

type Kind =
  "today" | "course" | "scales" | "chords" | "patterns" | "studies" | "sight" | "notes" | "ear";

interface Choices {
  kind: Kind;
  /** Index in EXERCISE_LEVELS */
  level: number;
  octaves: Octaves;
  hands: ExerciseHands;
  minorForm: MinorForm;
  /** Of the finger patterns: "C:major" */
  patternKey: string;
  clefs: ClefChoice;
  ear: EarKind;
  studyLevel: number;
}

const STORAGE_KEY = "b2b-exercises";
const DEFAULT_CHOICES: Choices = {
  kind: "today",
  level: 0,
  octaves: 1,
  hands: "right",
  minorForm: "harmonic",
  patternKey: "C:major",
  clefs: "treble",
  ear: "intervals",
  studyLevel: 1,
};

const KINDS: { value: Kind; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "course", label: "Course" },
  { value: "scales", label: "Scales" },
  { value: "chords", label: "Chords" },
  { value: "patterns", label: "Patterns" },
  { value: "studies", label: "Studies" },
  { value: "sight", label: "Sight-reading" },
  { value: "notes", label: "Note reading" },
  { value: "ear", label: "Ear" },
];
const LEVELS = EXERCISE_LEVELS.map((l, i) => ({ value: i, label: l.label }));
/** Every key, the major ones first, from few sharps and flats to many */
const PATTERN_KEYS = (["major", "minor"] as const).flatMap((mode) =>
  EXERCISE_LEVELS.flatMap((l) =>
    l[mode].map((tonic) => ({ value: `${tonic}:${mode}`, label: `${keyLabel(tonic)} ${mode}` }))
  )
);
const STUDY_LEVEL_OPTIONS = STUDY_LEVELS.map((n) => ({ value: n, label: `Level ${n}` }));
const OCTAVES: { value: Octaves; label: string }[] = [
  { value: 1, label: "1 octave" },
  { value: 2, label: "2 octaves" },
  { value: 3, label: "3 octaves" },
];
const HANDS: { value: ExerciseHands; label: string }[] = [
  { value: "right", label: "Right hand" },
  { value: "left", label: "Left hand" },
  { value: "both", label: "Both hands" },
  { value: "contrary", label: "Contrary motion" },
];
const MINOR_FORMS: { value: MinorForm; label: string }[] = [
  { value: "harmonic", label: "Harmonic minor" },
  { value: "melodic", label: "Melodic minor" },
  { value: "natural", label: "Natural minor" },
];
const CLEFS: { value: ClefChoice; label: string }[] = [
  { value: "treble", label: "Treble clef" },
  { value: "bass", label: "Bass clef" },
  { value: "both", label: "Both clefs" },
];
const LENGTHS: { value: RoutineLength; label: string }[] = [
  { value: 10, label: "10 minutes" },
  { value: 20, label: "20 minutes" },
  { value: 30, label: "30 minutes" },
];

/** What was chosen last time; anything unknown falls back to the default */
function loadChoices(): Choices {
  try {
    const c = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Choices>;
    const pick = <T,>(options: { value: T }[], value: unknown, fallback: T): T =>
      options.find((o) => o.value === value)?.value ?? fallback;
    return {
      kind: pick(KINDS, c.kind, DEFAULT_CHOICES.kind),
      level: pick(LEVELS, c.level, DEFAULT_CHOICES.level),
      octaves: pick(OCTAVES, c.octaves, DEFAULT_CHOICES.octaves),
      hands: pick(HANDS, c.hands, DEFAULT_CHOICES.hands),
      minorForm: pick(MINOR_FORMS, c.minorForm, DEFAULT_CHOICES.minorForm),
      patternKey: pick(PATTERN_KEYS, c.patternKey, DEFAULT_CHOICES.patternKey),
      clefs: pick(CLEFS, c.clefs, DEFAULT_CHOICES.clefs),
      ear: pick(EAR_KINDS, c.ear, DEFAULT_CHOICES.ear),
      studyLevel: pick(STUDY_LEVEL_OPTIONS, c.studyLevel, DEFAULT_CHOICES.studyLevel),
    };
  } catch {
    return DEFAULT_CHOICES;
  }
}

export function ExercisesView() {
  const {
    library,
    setAppMode,
    openExercise,
    document: openDoc,
  } = useAppState("library", "setAppMode", "openExercise", "document");
  const [choices, setChoices] = useState(loadChoices);
  const { routine, prepare } = useRoutine();
  const course = useCourse();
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

  const { kind, level, clefs, ear, studyLevel } = choices;
  /** Today's routine is on ear training: only that, under its bar */
  const routineEar = activeEar(routine);
  // And so are the rounds of the course
  const courseStep = activeStep(course);
  const round =
    courseStep?.spec.kind === "ear" || courseStep?.spec.kind === "notes" ? courseStep.spec : null;
  const keepRound = (right: number) => courseStep && course.record(courseStep, right);
  /** The course's own grade, at the unit to go on with */
  const chooseGrade = (grade: number) => {
    const finished = COURSE[grade]!.units.map((u) =>
      u.steps.every((s) => stepState(s, course, library).done)
    );
    course.choose(grade, unitToDo(finished) ?? 0);
  };
  // Only scales go in contrary motion, up to two octaves and not in the
  // melodic minor; chords and patterns go up to two octaves. The choice made for the
  // others is kept.
  const contrary = kind === "scales" && choices.hands === "contrary";
  const handOptions = kind === "scales" ? HANDS : HANDS.slice(0, 3);
  const hands = choices.hands === "contrary" && !contrary ? "both" : choices.hands;
  const oneOrBoth = hands === "contrary" ? "both" : hands;
  const octaveOptions =
    contrary || kind === "chords" || kind === "patterns" ? OCTAVES.slice(0, 2) : OCTAVES;
  const octaves = octaveOptions.length < 3 && choices.octaves === 3 ? 2 : choices.octaves;
  const minorForms = contrary ? MINOR_FORMS.filter((f) => f.value !== "melodic") : MINOR_FORMS;
  const minorForm = contrary && choices.minorForm === "melodic" ? "harmonic" : choices.minorForm;

  const entries = new Map(library.map((e) => [e.id, e]));
  const sections = ((): [string, (PracticeSpec | Study)[]][] => {
    const grade = EXERCISE_LEVELS[level]!;
    if (kind === "scales") {
      const { scales, arpeggios } = levelExercises(grade, { octaves, hands, minorForm });
      return [
        ["Scales", scales],
        ["Arpeggios", arpeggios],
      ];
    }
    if (kind === "chords") {
      const { triad, broken, seventh } = levelChords(grade, { octaves, hands });
      return [
        ["Chords and inversions", triad],
        ["Broken chords", broken],
        ["Dominant sevenths", seventh],
      ];
    }
    if (kind === "patterns") {
      const [tonic, mode] = choices.patternKey.split(":") as [string, Mode];
      const { five, wide } = keyPatterns({ tonic, mode }, { octaves, hands });
      return [
        ["Five notes", five],
        ["With a stretch", wide],
      ];
    }
    if (kind === "studies") return levelStudies(studyLevel);
    if (kind === "sight") {
      const last = (e: SongEntry) => e.playedAt ?? e.openedAt;
      const played = [...library]
        .sort((a, b) => last(b).localeCompare(last(a)))
        .map((e) => sightFromId(e.id))
        .filter((s) => s !== null)
        .filter((s) => s.level === level && s.hands === oneOrBoth);
      return [["Played", played]];
    }
    return [];
  })();

  return (
    <div
      data-testid="exercises"
      style={{
        position: "fixed",
        top:
          routineEar || round
            ? `calc(var(--header-height) + ${ROUTINE_BAR_HEIGHT}px)`
            : "var(--header-height)",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 50,
        overflowY: "auto",
        paddingLeft: "var(--safe-left)",
        paddingRight: "var(--safe-right)",
        background: "var(--color-notes-bg)",
      }}
    >
      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "20px 20px 40px" }}>
        {routineEar ? (
          <EarTraining key={routineEar.ear} level={routineEar.level} kind={routineEar.ear} />
        ) : round?.kind === "ear" ? (
          <EarTraining
            key={courseStep?.key}
            level={round.level}
            kind={round.ear}
            onRound={keepRound}
          />
        ) : round ? (
          <NoteReading
            key={courseStep?.key}
            level={round.level}
            clefs={round.clefs}
            onRound={keepRound}
          />
        ) : (
          <>
            {/* What to practise, and how: the settings show only what's chosen */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px 16px",
                marginBottom: 20,
              }}
            >
              <PillGroup
                label="Type"
                options={KINDS}
                value={kind}
                onChange={(k) => choose({ kind: k })}
              />
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {kind === "studies" ? (
                  <ChoiceMenu
                    label="Level"
                    align="right"
                    options={STUDY_LEVEL_OPTIONS}
                    value={studyLevel}
                    onChange={(l) => choose({ studyLevel: l })}
                  />
                ) : kind === "patterns" ? (
                  <ChoiceMenu
                    label="Key"
                    options={PATTERN_KEYS}
                    value={choices.patternKey}
                    onChange={(patternKey) => choose({ patternKey })}
                  />
                ) : kind === "course" ? (
                  <ChoiceMenu
                    label="Grade"
                    align="right"
                    options={LEVELS}
                    value={course.grade}
                    onChange={chooseGrade}
                  />
                ) : (
                  <ChoiceMenu
                    label="Grade"
                    options={LEVELS}
                    value={level}
                    // Each level has its usual length; it can be changed after
                    onChange={(l) => choose({ level: l, octaves: EXERCISE_LEVELS[l]!.octaves })}
                  />
                )}
                {kind === "studies" || kind === "course" ? null : kind === "notes" ? (
                  <ChoiceMenu
                    label="Clef"
                    align="right"
                    options={CLEFS}
                    value={clefs}
                    onChange={(c) => choose({ clefs: c })}
                  />
                ) : kind === "ear" ? (
                  <ChoiceMenu
                    label="Exercise"
                    align="right"
                    options={EAR_KINDS}
                    value={ear}
                    onChange={(e) => choose({ ear: e })}
                  />
                ) : (
                  <ChoiceMenu
                    label="Hands"
                    align="right"
                    options={handOptions}
                    value={hands}
                    onChange={(h) => choose({ hands: h })}
                  />
                )}
                {kind === "today" && (
                  <ChoiceMenu
                    label="Length"
                    align="right"
                    options={LENGTHS}
                    value={routine?.length ?? DEFAULT_LENGTH}
                    onChange={(length) => prepare({ level, hands: oneOrBoth, length })}
                  />
                )}
                {(kind === "scales" || kind === "chords" || kind === "patterns") && (
                  <ChoiceMenu
                    label="Octaves"
                    align="right"
                    options={octaveOptions}
                    value={octaves}
                    onChange={(o) => choose({ octaves: o })}
                  />
                )}
              </div>
            </div>

            {kind === "today" && <Today level={level} hands={oneOrBoth} />}

            {kind === "course" && <Course />}

            {/* A new round for each grade and clef */}
            {kind === "notes" && (
              <NoteReading key={`${level}:${clefs}`} level={level} clefs={clefs} />
            )}
            {kind === "ear" && <EarTraining key={`${level}:${ear}`} level={level} kind={ear} />}

            {kind === "sight" && <NextPiece level={level} hands={oneOrBoth} />}

            {sections.map(
              ([heading, specs]) =>
                specs.length > 0 && (
                  <section key={heading} style={{ marginBottom: 20 }}>
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "4px 16px",
                        marginBottom: 8,
                      }}
                    >
                      <h2 className="title-hand" style={{ fontSize: 22 }}>
                        {heading}
                      </h2>
                      {heading === "Scales" && (
                        <ChoiceMenu
                          label="Minor scales"
                          align="right"
                          options={minorForms}
                          value={minorForm}
                          onChange={(f) => choose({ minorForm: f })}
                        />
                      )}
                    </div>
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
                        const id = spec.kind === "study" ? studyId(spec) : practiceId(spec);
                        const isOpen = openDoc?.id === id;
                        return (
                          <ExerciseCard
                            key={id}
                            spec={spec}
                            entry={entries.get(id) ?? null}
                            isOpen={isOpen}
                            onOpen={() =>
                              isOpen ? setAppMode("practice") : void openExercise(spec)
                            }
                          />
                        );
                      })}
                    </div>
                  </section>
                )
            )}
            {kind === "studies" && (
              <p style={{ fontSize: 11, color: "var(--color-text-muted)" }}>
                Public domain scores from PDMX, by way of the Keyframe Library.
              </p>
            )}
          </>
        )}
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

function cardTitle(spec: PracticeSpec | Study): string {
  if (spec.kind === "study") return spec.name;
  if (spec.kind === "pattern") return `Pattern ${spec.pattern}`;
  return spec.kind === "sight" ? `Piece ${spec.piece}` : exerciseName(spec);
}

function cardSummary(spec: PracticeSpec | Study): string {
  if (spec.kind === "study") return studySummary(spec);
  if (spec.kind === "pattern")
    return `Fingers ${fingerSummary(spec, spec.hands === "left" ? "left" : "right")}`;
  return spec.kind === "sight" ? sightSummary(spec) : signatureLabel(spec);
}

/** One you haven't seen: which one makes no difference, so there's no list to choose from */
function NextPiece({ level, hands }: Pick<SightSpec, "level" | "hands">) {
  const { library, openExercise } = useAppState("library", "openExercise");
  const { skipped, skip } = useSkipped();
  const spec = nextPiece({ level, hands }, library, skipped);

  return (
    <section aria-labelledby="next-piece" style={{ marginBottom: 20 }}>
      <h2 id="next-piece" className="title-hand" style={{ marginBottom: 8, fontSize: 22 }}>
        Next piece
      </h2>
      <div
        data-testid="next-piece"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "12px 14px",
          background: "var(--color-surface)",
          border: "1.5px solid var(--color-line)",
          borderRadius: 12,
        }}
      >
        <div aria-live="polite" aria-atomic="true">
          <div className="title-hand" style={{ fontSize: 18 }}>
            {cardTitle(spec)}
          </div>
          <div style={{ marginTop: 4, fontSize: 11, color: "var(--color-text-muted)" }}>
            {cardSummary(spec)}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <DialogButton onClick={() => skip(spec)}>Skip</DialogButton>
          <DialogButton primary onClick={() => void openExercise(spec)}>
            Start
          </DialogButton>
        </div>
      </div>
    </section>
  );
}

function ExerciseCard({
  spec,
  entry,
  isOpen,
  onOpen,
}: {
  spec: PracticeSpec | Study;
  /** There once it has been opened */
  entry: SongEntry | null;
  isOpen: boolean;
  onOpen: () => void;
}) {
  const [hover, setHover] = useState(false);
  const best = entry && bestForSong(entry.fingerprint);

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
          border: `1.5px solid ${isOpen ? "var(--color-accent)" : hover ? "var(--color-accent)" : "var(--color-line)"}`,
          borderRadius: 12,
          boxShadow: hover
            ? "0 4px 16px color-mix(in srgb, var(--color-accent) 12%, transparent)"
            : "none",
          cursor: "pointer",
          transition: "border-color 0.12s, box-shadow 0.12s",
        }}
      >
        <span className="title-hand" style={{ fontSize: 18 }}>
          {cardTitle(spec)}
        </span>
        <span
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "4px 6px",
            minHeight: 22, // a pill's, so the cards are as tall with and without one
            fontSize: 11,
            color: "var(--color-text-muted)",
          }}
        >
          {cardSummary(spec)}
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              marginLeft: "auto",
              whiteSpace: "nowrap",
            }}
          >
            {best && (
              <Pill tone="muted" title={`Best Test Mode score, at ${best.tempoPct}% tempo`}>
                Best {best.score}%
              </Pill>
            )}
            {isOpen ? (
              <Pill tone="accent">Open</Pill>
            ) : (
              entry?.playedAt && `Played ${relativeDay(entry.playedAt)}`
            )}
          </span>
        </span>
      </button>
    </div>
  );
}
