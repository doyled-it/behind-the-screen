import type { BlockCreature } from "./encounter-block";

export interface EncounterCreature {
  name: string;
  count: number;
}

export interface EncounterSpec {
  name: string;
  creatures: EncounterCreature[];
  notes?: string;
  /** The builder's own state (party levels, hazards). Opaque to the walkthrough. */
  build?: unknown;
}

export type EncounterDifficulty = "trivial" | "low" | "moderate" | "high";

export interface EncounterRating {
  difficulty?: EncounterDifficulty;
  xp?: number;
  partyLevel?: number;
  /** Plain-language warnings, shown on the review screen. */
  warnings: string[];
  /** Creatures with per-creature xp and hp. When set, written in place of the typed ones. */
  creatures?: BlockCreature[];
  /** Note text. When set, written in place of the DM's notes. */
  body?: string;
}

export interface BuildRequest {
  campaign: string;
  session: { number: number; name: string };
  /** Names of the creature notes the DM could pick from. */
  creatureNames: string[];
  /** Names of the new encounters already in this step. A build cannot reuse one of them. */
  takenNames?: string[];
}

/**
 * The seam for the encounter builder (#22). The built-in `manualEncounterBuilder` does nothing, so
 * the walkthrough works with no builder. #20's difficulty engine plugs in through `rate`.
 */
export interface EncounterBuilder {
  /** `"manual"` for the built-in. */
  readonly id: string;
  /** Button text for opening the builder. */
  readonly label?: string;
  /** True only when `build` works. */
  isAvailable(): boolean;
  /** Open the builder. Resolve to what the DM made, or null when they cancelled. */
  build(request: BuildRequest, signal?: AbortSignal): Promise<EncounterSpec | null>;
  /** Rate a spec. Null means no keys are written. */
  rate(spec: EncounterSpec, ctx: { campaign: string }): Promise<EncounterRating | null>;
}

export const manualEncounterBuilder: EncounterBuilder = {
  id: "manual",
  isAvailable: () => false,
  build: () => Promise.resolve(null),
  rate: () => Promise.resolve(null),
};
