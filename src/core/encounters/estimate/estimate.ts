import type { NoteEntry } from "../../note-index";
import { creatureFromEntry } from "../creatures";
import type { CreatureInput } from "../types";
import { readFeatures } from "./features";
import { estimateFromFeatures, type HomebrewEstimate, type Model } from "./model";
import { DAMAGE_TYPE_WEIGHTS, TABLES } from "./tables";

/** The model fitted from the SRD 5.2.1 stat blocks. */
export const DEFAULT_MODEL: Model = { tables: TABLES, weights: DAMAGE_TYPE_WEIGHTS };

/**
 * Estimate the challenge rating of a homebrew creature from its Fantasy Statblocks frontmatter.
 * The result carries the defensive and offensive CR, the combined CR, a lair figure when there are
 * legendary or lair actions, and the reasoning with its numbers. Never throws.
 */
export function estimateHomebrewCr(frontmatter: Record<string, unknown>): HomebrewEstimate {
  return estimateFromFeatures(readFeatures(frontmatter), DEFAULT_MODEL);
}

function hasValue(value: unknown): boolean {
  return (
    value !== undefined && value !== null && !(typeof value === "string" && value.trim() === "")
  );
}

/**
 * A creature for the encounter engine from a creature note. When the note has neither `cr` nor
 * `xp`, the creature carries an estimate, which the engine uses and flags as estimated.
 */
export function creatureWithEstimate(entry: NoteEntry): CreatureInput | undefined {
  const creature = creatureFromEntry(entry);
  if (!creature) return undefined;
  if (hasValue(creature.cr) || hasValue(creature.xp)) return creature;
  const e = estimateHomebrewCr(entry.frontmatter);
  if (e.estimate) creature.estimate = e.estimate;
  return creature;
}
