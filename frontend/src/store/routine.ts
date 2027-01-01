/** Today's routine (utils/routine.ts), kept on this device, and moving through it. */
import { create } from "zustand";
import {
  allDone,
  countPractice,
  leaveStep,
  planRoutine,
  stepAfter,
  swapStep,
  type Routine,
  type RoutineContext,
  type RoutineHands,
  type RoutineLength,
} from "../utils/routine";
import { dayKey, loadPracticeLog } from "./practiceLog";
import { useAppStore } from "./useAppStore";

const STORAGE_KEY = "b2b-routine";
export const DEFAULT_LENGTH: RoutineLength = 20;

interface RoutineState {
  routine: Routine | null;
  /** Plan today for this grade and hands, keeping what's been practised today */
  prepare: (choice: { level: number; hands: RoutineHands; length?: RoutineLength }) => void;
  swap: (index: number) => void;
  /** Open a step and start its clock */
  begin: (index: number) => Promise<void>;
  /** On to the next step, or back to the list after the last */
  next: () => Promise<void>;
  /** The step being practised is over, or left for later */
  leave: () => void;
  /** Back to the list, leaving the rest for later */
  end: () => void;
  /** Another session today, with other things in it */
  renew: () => void;
  /** Seconds just practised on a piece */
  count: (id: string, seconds: number) => void;
}

function load(): Routine | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as {
      version?: number;
      routine?: Routine;
    } | null;
    const routine = saved?.version === 1 ? saved.routine : undefined;
    if (!routine || !Array.isArray(routine.steps)) return null;
    // Yesterday's isn't picked up in the middle
    return routine.day === dayKey(new Date()) ? routine : { ...routine, active: null };
  } catch {
    return null;
  }
}

export const useRoutine = create<RoutineState>((set, get) => {
  const keep = (routine: Routine) => {
    set({ routine });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, routine }));
    } catch {
      /* storage unavailable: it lasts until the app closes */
    }
  };
  const context = (choice: { level: number; hands: RoutineHands }): RoutineContext => ({
    level: choice.level,
    hands: choice.hands,
    library: useAppStore.getState().library,
    log: loadPracticeLog(),
    today: new Date(),
  });

  return {
    routine: load(),

    prepare: ({ level, hands, length }) => {
      const { routine } = get();
      keep(
        planRoutine(
          context({ level, hands }),
          length ?? routine?.length ?? DEFAULT_LENGTH,
          // The app may have been open since another day
          routine
        )
      );
    },

    swap: (index) => {
      const { routine } = get();
      if (routine) keep(swapStep(routine, index, context(routine)));
    },

    begin: async (index) => {
      const { routine } = get();
      const step = routine?.steps[index];
      if (!routine || !step) return;
      keep({ ...routine, active: index });
      const app = useAppStore.getState();
      if (step.spec?.kind === "ear") return app.setAppMode("exercises"); // it shows the step
      if (app.document?.id === step.id) app.setAppMode("practice");
      else if (step.spec) await app.openExercise(step.spec);
      else await app.openSong(step.id);
      // Deleted meanwhile: the app said so, and there's nothing to practise
      const { routine: now } = get();
      if (now?.active === index && useAppStore.getState().document?.id !== step.id)
        keep({ ...now, active: null });
    },

    next: async () => {
      const { routine } = get();
      if (!routine || routine.active === null) return;
      const following = stepAfter(routine, routine.active);
      keep(leaveStep(routine));
      if (following === null) backToList();
      else await get().begin(following);
    },

    leave: () => {
      const { routine } = get();
      if (routine && routine.active !== null) keep(leaveStep(routine));
    },

    end: () => {
      get().leave();
      backToList();
    },

    renew: () => {
      const { routine } = get();
      if (routine && allDone(routine)) keep(planRoutine(context(routine), routine.length));
    },

    count: (id, seconds) => {
      const { routine } = get();
      if (!routine || routine.active === null) return;
      const counted = countPractice(routine, id, seconds);
      if (counted !== routine) keep(counted);
    },
  };
});

/** From a step back to the steps, in Exercises */
export function backToList() {
  const app = useAppStore.getState();
  app.pause();
  app.setAppMode("exercises");
}
