/** The groups the settings are in, in the order of the first page */
import type { ReactNode } from "react";
import { BackupGroup } from "./BackupGroup";
import {
  Colours,
  FallingNotes,
  HandsAndFingers,
  Keyboard,
  Practice,
  SheetMusic,
  Sound,
} from "./groups";

export interface Group {
  name: string;
  /** Lines in a 24 x 24 square */
  icon: string;
  Body: () => ReactNode;
}

export const GROUPS: Group[] = [
  {
    name: "Colours",
    icon: "M12 3a9 9 0 1 0 0 18c2 0 1-2.4 2-3.4S21 17 21 12a9 9 0 0 0-9-9M8 11h.01M11 7.5h.01M15.5 8.5h.01",
    Body: Colours,
  },
  {
    name: "Keyboard",
    icon: "M3 5h18v14H3zM9 5v14M15 5v14M7.5 5v8h3V5M13.5 5v8h3V5",
    Body: Keyboard,
  },
  {
    name: "Hands and fingers",
    icon: "M7 12V6.5a1.5 1.5 0 0 1 3 0V11m0-6a1.5 1.5 0 0 1 3 0v6m0-5a1.5 1.5 0 0 1 3 0v6m0-3a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7c-3 0-4.5-1.5-6-4l-2-3.5a1.5 1.5 0 0 1 2.6-1.5L7 13",
    Body: HandsAndFingers,
  },
  {
    name: "Falling notes",
    icon: "M5 3v7h4V3zM10 9v8h4V9zM15 4v5h4V4zM3 21h18",
    Body: FallingNotes,
  },
  {
    name: "Sheet music",
    icon: "M3 5h18M3 9h18M3 13h18M3 17h18M9 17a2 2 0 1 1-2-2h2V7l7-1.5",
    Body: SheetMusic,
  },
  {
    name: "Sound",
    icon: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11",
    Body: Sound,
  },
  { name: "Practice", icon: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 2", Body: Practice },
  {
    name: "Backup and reset",
    icon: "M20 7c0 1.7-3.6 3-8 3S4 8.7 4 7s3.6-3 8-3 8 1.3 8 3zM4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
    Body: BackupGroup,
  },
];
