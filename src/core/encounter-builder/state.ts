import type { PartyMemberInput } from "../encounters";
import type { CampaignContext } from "../post-session/context";

export type Aim = "low" | "moderate" | "high";

export interface MonsterLine {
  name: string;
  count: number;
  /** A CR the DM typed. Used only when the creature has no published `cr` or `xp`. */
  cr?: string;
  /** HP for each creature, when the DM changed it from the stat block. */
  hp?: number;
  inLair?: boolean;
  /** XP for each creature when it fights in its lair. */
  lairXp?: number;
}

export interface PartyPick {
  name: string;
  /** As written in the note. The engine reads it and warns. */
  level: unknown;
  in: boolean;
  guest?: boolean;
}

export type Favours = "monsters" | "party" | "both";

/** A piece of terrain, a hazard or an environment effect, in the DM's own words. */
export interface Condition {
  name: string;
  text?: string;
  favours: Favours;
  /** The DM's own XP number. The SRD gives none. */
  xp?: number;
}

export interface BuilderState {
  name: string;
  notes: string;
  sessionPath: string | null;
  aim: Aim;
  party: PartyPick[];
  monsters: MonsterLine[];
  conditions: Condition[];
}

export function emptyState(party: PartyPick[], sessionPath: string | null): BuilderState {
  return {
    name: "",
    notes: "",
    sessionPath,
    aim: "high",
    party,
    monsters: [],
    conditions: [],
  };
}

/** Every character starts in the fight. */
export function partyPicks(members: PartyMemberInput[]): PartyPick[] {
  return members.map((m) => ({ name: m.name ?? "Character", level: m.level, in: true }));
}

/** A whole number from 1 to 99. Blank, zero, negative or unreadable gives 1; huge gives 99. */
export function clampCount(n: unknown): number {
  const v = typeof n === "string" && n.trim() !== "" ? Number(n) : n;
  if (typeof v !== "number" || Number.isNaN(v)) return 1;
  return Math.min(99, Math.max(1, Math.floor(v)));
}

/** Add a monster. The same name (any case) adds to the existing line's count. */
export function addMonster(s: BuilderState, name: string, count = 1): BuilderState {
  const trimmed = name.trim();
  if (trimmed === "") return s;
  const at = s.monsters.findIndex((m) => m.name.toLowerCase() === trimmed.toLowerCase());
  if (at < 0) {
    return { ...s, monsters: [...s.monsters, { name: trimmed, count: clampCount(count) }] };
  }
  const monsters = s.monsters.map((m, i) =>
    i === at ? { ...m, count: clampCount(m.count + clampCount(count)) } : m,
  );
  return { ...s, monsters };
}

/** The campaign's characters, read from their notes' `level`. */
export function partyFromContext(ctx: CampaignContext): PartyPick[] {
  return partyPicks(ctx.pcs.map((pc) => ({ name: pc.name, level: pc.fm["level"] })));
}
