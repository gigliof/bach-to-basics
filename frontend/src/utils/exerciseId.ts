/** Exercises (utils/exercises.ts) have ids that start with this */
export const EXERCISE_ID_PREFIX = "exercise:";

/** Made by the app, not imported: kept out of the Library */
export const isExerciseId = (id: string) => id.startsWith(EXERCISE_ID_PREFIX);

/** What the practice log calls the note reading cards, which aren't a piece */
export const NOTE_READING_ID = `${EXERCISE_ID_PREFIX}notes`;

/** And each kind of ear training ("intervals", "chords"…) */
export const earTrainingId = (kind: string) => `${EXERCISE_ID_PREFIX}ear:${kind}`;
