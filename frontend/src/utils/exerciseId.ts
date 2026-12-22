/** Exercises (utils/exercises.ts) have ids that start with this */
export const EXERCISE_ID_PREFIX = "exercise:";

/** Made by the app, not imported: kept out of the Library */
export const isExerciseId = (id: string) => id.startsWith(EXERCISE_ID_PREFIX);
