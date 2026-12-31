import type { StepId } from "./steps";

/** Everything the DM entered, serialisable. A key is present only when that step has content. */
export interface Draft {
  sessionPath: string | null;
  createSessionNumber?: number;
  when?: {
    played: string;
    attendees: string[];
    fcDate?: string;
    fcEnd?: string;
    events: { name: string; date: string; description?: string }[];
  };
  log?: { gm: string; recap: string };
  secrets?: { revealed: string[]; carry: string[] };
  npcs?: {
    updates: { path: string; status?: string; location?: string; note?: string }[];
    added: { name: string; role?: string; status?: string }[];
  };
  threads?: {
    updates: {
      path: string;
      action: "advance" | "resolve" | "dormant" | "reopen";
      note?: string;
    }[];
    added: { name: string; kind: string }[];
  };
  loot?: {
    added: {
      name: string;
      holder?: string;
      value?: string;
      rarity?: string;
      description?: string;
    }[];
    updates: { path: string; holder?: string; status?: string }[];
  };
  places?: {
    visited: string[];
    added: { name: string; parent?: string; kind?: string }[];
  };
  next?: { seeds: string[]; createNext: boolean };
}

export function emptyDraft(sessionPath: string | null): Draft {
  return { sessionPath };
}

const KEYS: readonly [StepId, keyof Draft][] = [
  ["post-when", "when"],
  ["post-log", "log"],
  ["post-secrets", "secrets"],
  ["post-npcs", "npcs"],
  ["post-threads", "threads"],
  ["post-loot", "loot"],
  ["post-places", "places"],
  ["post-next", "next"],
];

/** The steps whose key is present in the draft, in step order. */
export function completedSteps(d: Draft): StepId[] {
  return KEYS.filter(([, key]) => d[key] !== undefined).map(([id]) => id);
}
