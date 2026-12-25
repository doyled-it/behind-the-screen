export type StepId =
  | "post-when"
  | "post-log"
  | "post-secrets"
  | "post-npcs"
  | "post-threads"
  | "post-loot"
  | "post-places"
  | "post-next";

export interface StepInfo {
  id: StepId;
  title: string;
  help: string;
  /** A lucide icon name. */
  icon: string;
}

/** The walkthrough steps, in order. `help` says what the step writes. */
export const STEPS: readonly StepInfo[] = [
  {
    id: "post-when",
    title: "When and who",
    help: "Sets the played date, who attended and any story-time events on the session note.",
    icon: "calendar",
  },
  {
    id: "post-log",
    title: "Log and recap",
    help: "Adds the GM log and the player recap to the session note.",
    icon: "scroll-text",
  },
  {
    id: "post-secrets",
    title: "Secrets and clues",
    help: "Marks revealed secrets and carries unrevealed ones to the next session.",
    icon: "key-round",
  },
  {
    id: "post-npcs",
    title: "NPCs",
    help: "Updates NPC notes and creates new ones, and links them from the session.",
    icon: "users",
  },
  {
    id: "post-threads",
    title: "Threads",
    help: "Advances, resolves or opens plot threads and logs the change.",
    icon: "waypoints",
  },
  {
    id: "post-loot",
    title: "Loot",
    help: "Creates loot notes and updates who holds existing items.",
    icon: "gem",
  },
  {
    id: "post-places",
    title: "Places",
    help: "Links visited locations on the session note and creates new ones.",
    icon: "map-pin",
  },
  {
    id: "post-next",
    title: "Next session",
    help: "Writes seeds for the next session and can create its note.",
    icon: "arrow-right",
  },
];
