export type PrepStepId =
  | "pre-brief"
  | "pre-strong-start"
  | "pre-threads"
  | "pre-scenes"
  | "pre-secrets"
  | "pre-npcs"
  | "pre-places"
  | "pre-encounters";

export interface PrepStepInfo {
  id: PrepStepId;
  title: string;
  help: string;
  /** A lucide icon name. */
  icon: string;
  /** False for the read-only brief: it has no draft key and is never written to `bts-steps-done`. */
  writes: boolean;
}

/** The prep walkthrough steps, in order. `help` says what the step writes. */
export const PREP_STEPS: readonly PrepStepInfo[] = [
  {
    id: "pre-brief",
    title: "Where we left off",
    help: "A read-only look at last session. Nothing is written on this step.",
    icon: "book-open",
    writes: false,
  },
  {
    id: "pre-strong-start",
    title: "Strong start",
    help: "Writes the opening scene under Strong start in your GM notes.",
    icon: "zap",
    writes: true,
  },
  {
    id: "pre-threads",
    title: "Threads in play",
    help: "Links the open threads this session touches on the session note.",
    icon: "waypoints",
    writes: true,
  },
  {
    id: "pre-scenes",
    title: "Scenes",
    help: "Adds scene beats under Scenes in your GM notes.",
    icon: "clapperboard",
    writes: true,
  },
  {
    id: "pre-secrets",
    title: "Secrets and clues",
    help: "Adds new secrets as tasks with block ids under Secrets and clues.",
    icon: "key-round",
    writes: true,
  },
  {
    id: "pre-npcs",
    title: "NPCs",
    help: "Links the NPCs who appear and creates new NPC notes.",
    icon: "users",
    writes: true,
  },
  {
    id: "pre-places",
    title: "Places",
    help: "Links the locations that appear and creates new ones.",
    icon: "map-pin",
    writes: true,
  },
  {
    id: "pre-encounters",
    title: "Encounters",
    help: "Links existing encounter notes or creates new ones with an Initiative Tracker block.",
    icon: "swords",
    writes: true,
  },
];
