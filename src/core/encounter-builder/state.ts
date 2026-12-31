import type { PartyMemberInput } from "../encounters";
import { isActivePc } from "../encounters/party";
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
  /** XP for each creature in its lair, only when the DM typed it. Otherwise it follows the CR. */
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

/** A whole number of at least 1. Blank, zero, negative or unreadable gives 1. */
export function wholeCount(n: unknown): number {
  const v = typeof n === "string" && n.trim() !== "" ? Number(n) : n;
  if (typeof v !== "number" || !Number.isFinite(v)) return 1;
  return Math.max(1, Math.floor(v));
}

/** The builder's own count field: a whole number from 1 to 99. */
export function clampCount(n: unknown): number {
  if (n === Infinity) return 99;
  return Math.min(99, wholeCount(n));
}

/** A hazard row with no name, no text and no XP. It adds nothing. */
export function isBlankCondition(c: Condition): boolean {
  return c.name.trim() === "" && (c.text ?? "").trim() === "" && c.xp === undefined;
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
  return partyPicks(
    ctx.pcs
      .filter((pc) => isActivePc(pc.fm))
      .map((pc) => ({ name: pc.name, level: pc.fm["level"] })),
  );
}

/**
 * A saved party brought up to date: levels come from the campaign now, characters who joined are
 * ticked, those who are gone (or dead, or retired) are dropped, and the DM's ticks and guests stay.
 */
export function refreshParty(
  saved: readonly PartyPick[],
  current: readonly PartyPick[],
): PartyPick[] {
  const key = (name: string) => name.trim().toLowerCase();
  const before = new Map(saved.filter((p) => p.guest !== true).map((p) => [key(p.name), p]));
  const out: PartyPick[] = current.map((c) => ({ ...c, in: before.get(key(c.name))?.in ?? true }));
  for (const g of saved) if (g.guest === true) out.push({ ...g });
  return out;
}
