import type { PrepStepId } from "./steps";

export interface PrepEncounterAnswer {
  name: string;
  notes?: string;
  creatures: { name: string; count: number }[];
  /** One of the schema's difficulty values, only when the DM chose it. */
  difficulty?: string;
  /** The builder's own state, passed back to `rate`. */
  build?: unknown;
}

/** Everything the DM entered, serialisable. A key is present only when that step has content. */
export interface PrepDraft {
  sessionPath: string | null;
  createSessionNumber?: number;
  strongStart?: { text: string };
  /** Paths of thread notes this session touches. */
  threads?: { inPlay: string[] };
  /** Scene beats to add, one line each. */
  scenes?: { add: string[] };
  /** New secrets, one line each. */
  secrets?: { add: string[] };
  npcs?: {
    /** Paths of existing NPC notes that appear. */
    appear: string[];
    added: { name: string; role?: string; status?: string }[];
  };
  places?: {
    /** Paths of existing location notes that appear. */
    appear: string[];
    added: { name: string; parent?: string; kind?: string }[];
  };
  encounters?: {
    /** Paths of existing encounter notes to link to this session. */
    link: string[];
    added: PrepEncounterAnswer[];
  };
}

export function emptyPrepDraft(sessionPath: string | null): PrepDraft {
  return { sessionPath };
}

export type PrepDraftKey = Exclude<keyof PrepDraft, "sessionPath" | "createSessionNumber">;

/** The draft key each writing step owns. */
export const PREP_KEYS: Record<Exclude<PrepStepId, "pre-brief">, PrepDraftKey> = {
  "pre-strong-start": "strongStart",
  "pre-threads": "threads",
  "pre-scenes": "scenes",
  "pre-secrets": "secrets",
  "pre-npcs": "npcs",
  "pre-places": "places",
  "pre-encounters": "encounters",
};

/** The steps whose key is present in the draft, in step order. */
export function completedPrepSteps(d: PrepDraft): PrepStepId[] {
  return (Object.entries(PREP_KEYS) as [PrepStepId, PrepDraftKey][])
    .filter(([, key]) => d[key] !== undefined)
    .map(([id]) => id);
}
