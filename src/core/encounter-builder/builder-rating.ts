import { formatCr } from "../encounters/cr";
import type { EncounterRating, EncounterSpec } from "../pre-session/encounter-builder";
import type { CatalogCreature } from "./catalog";
import { blockCreatures, noteBody, noteKeys } from "./output";
import { readBuild } from "./read";
import {
  wholeCount,
  emptyState,
  refreshParty,
  type BuilderState,
  type Condition,
  type MonsterLine,
  type PartyPick,
} from "./state";

/** What the pre-session step carries for the builder, so a rating matches what the DM saw. */
export interface BuildMeta {
  party: PartyPick[];
  monsters: MonsterLine[];
  conditions: Condition[];
}

export function metaOf(state: BuilderState): BuildMeta {
  return {
    party: state.party.map((p) => ({ ...p })),
    monsters: state.monsters.map((m) => ({ ...m })),
    conditions: state.conditions.map((c) => ({ ...c })),
  };
}

export function specOf(state: BuilderState): EncounterSpec {
  const spec: EncounterSpec = {
    name: state.name,
    creatures: state.monsters.map((m) => ({ name: m.name, count: wholeCount(m.count) })),
    build: metaOf(state),
  };
  if (state.notes.trim() !== "") spec.notes = state.notes;
  return spec;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function asMeta(value: unknown): BuildMeta | undefined {
  if (!isRecord(value)) return undefined;
  const { party, monsters, conditions } = value;
  if (!Array.isArray(party) || !Array.isArray(monsters) || !Array.isArray(conditions)) {
    return undefined;
  }
  const ok =
    party.every(
      (p) => isRecord(p) && typeof p["name"] === "string" && typeof p["in"] === "boolean",
    ) &&
    monsters.every((m) => isRecord(m) && typeof m["name"] === "string") &&
    conditions.every(
      (c) =>
        isRecord(c) &&
        typeof c["name"] === "string" &&
        (c["favours"] === "monsters" || c["favours"] === "party" || c["favours"] === "both"),
    );
  return ok ? (value as unknown as BuildMeta) : undefined;
}

/**
 * A builder state for a spec. Names and counts come from the spec's creatures, so edits in the
 * walkthrough count. Party, hazards and per-creature settings come from `build` when it is usable.
 */
export function stateFromSpec(spec: EncounterSpec, party: PartyPick[]): BuilderState {
  const meta = asMeta(spec.build);
  const state = emptyState(meta ? refreshParty(meta.party, party) : party, null);
  state.name = spec.name;
  state.notes = spec.notes ?? "";
  state.monsters = spec.creatures.map((c) => {
    const line: MonsterLine = { name: c.name, count: wholeCount(c.count) };
    const same = meta?.monsters.find(
      (m) => m.name.trim().toLowerCase() === c.name.trim().toLowerCase(),
    );
    if (same?.cr !== undefined) line.cr = same.cr;
    if (same?.hp !== undefined) line.hp = same.hp;
    if (same?.inLair) line.inLair = true;
    if (same?.lairXp !== undefined) line.lairXp = same.lairXp;
    return line;
  });
  if (meta) state.conditions = meta.conditions.map((c) => ({ ...c }));
  return state;
}

/** Rate any spec, including one typed by hand in the walkthrough. Never throws. */
export function rateSpec(
  spec: EncounterSpec,
  party: PartyPick[],
  catalog: readonly CatalogCreature[],
): EncounterRating {
  const state = stateFromSpec(spec, party);
  const read = readBuild(state, catalog);
  const keys = noteKeys(read);
  const warnings = [
    ...read.rating.warnings.map((w) => w.message),
    ...read.lines
      .filter((l) => l.from === "estimate")
      .map(
        (l) =>
          `${l.name}: estimated CR${l.cr === undefined ? "" : ` ${formatCr(l.cr)}`}, not published.`,
      ),
  ];
  const rating: EncounterRating = {
    warnings,
    creatures: blockCreatures(read),
    body: noteBody(state, read),
  };
  if (keys.difficulty !== undefined) rating.difficulty = keys.difficulty;
  if (keys.xp !== undefined) rating.xp = keys.xp;
  if (keys.partyLevel !== undefined) rating.partyLevel = keys.partyLevel;
  return rating;
}
