import { parseCr, xpForCr } from "../encounters/cr";
import { rateEncounter } from "../encounters/rate";
import type {
  Band,
  Budget,
  CreatureInput,
  Driver,
  EncounterExtra,
  EncounterRating,
} from "../encounters/types";
import { findInCatalog, type CatalogCreature } from "./catalog";
import { XP_BY_CR } from "../encounters/srd";
import {
  isBlankCondition,
  wholeCount,
  type Aim,
  type BuilderState,
  type Condition,
  type Favours,
  type MonsterLine,
} from "./state";

/**
 * Where a line's CR came from. A lair changes the XP, not where the CR came from. `lair-xp` is a
 * line with no CR, counted from the lair XP the DM typed.
 */
export type XpFrom = "published" | "estimate" | "typed" | "lair-xp" | "unknown";

export interface LineRead {
  name: string;
  count: number;
  cr?: number;
  xpEach?: number;
  xpTotal: number;
  from: XpFrom;
  /** True when the XP is the lair figure rather than the normal one. */
  lair?: boolean;
  statHp?: number;
  hpEach?: number;
  creature?: CatalogCreature;
}

export interface BuildRead {
  rating: EncounterRating;
  lines: LineRead[];
  enemyCount: number;
  totalHp?: number;
  /** The XP window the DM aims for: more than `above`, at most `upTo`. Absent with no party. */
  target?: { above: number; upTo: number };
  /** 0 inside the window; negative by the XP short of it; positive by the XP over it. */
  offTarget: number;
}

/** The window for an aim: high is (moderate, high], moderate is (low, moderate], low is (0, low]. */
export function targetWindow(budget: Budget, aim: Aim): { above: number; upTo: number } {
  if (aim === "low") return { above: 0, upTo: budget.low };
  if (aim === "moderate") return { above: budget.low, upTo: budget.moderate };
  return { above: budget.moderate, upTo: budget.high };
}

export const BAND_TEXT: Record<Band, { title: string; meaning: string }> = {
  unrated: {
    title: "Not rated",
    meaning: "Add a character with a level and a creature with a challenge rating to get a rating.",
  },
  trivial: {
    title: "Trivial",
    meaning: "Less than half the Low budget. A warm-up, not a threat.",
  },
  low: { title: "Low", meaning: "Within the Low budget. Usually an easy fight for this party." },
  moderate: {
    title: "Moderate",
    meaning: "Within the Moderate budget. A fight that should cost the party some resources.",
  },
  high: {
    title: "High",
    meaning: "Within the High budget. A hard fight that can go badly for the party.",
  },
  "beyond-high": {
    title: "Past High",
    meaning: "More XP than the High budget, which is the top of the SRD guidance.",
  },
};

function validXp(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;
}

/** The XP of the next CR step above `cr`, as SRD lair stat blocks count a creature in its lair. */
export function nextCrXp(cr: number): number | undefined {
  const next = XP_BY_CR.filter(([c]) => c > cr).sort((a, b) => a[0] - b[0])[0];
  return next?.[1];
}

interface Resolved {
  input: CreatureInput;
  from: XpFrom;
  lair: boolean;
}

function resolveLine(m: MonsterLine, c: CatalogCreature | undefined, count: number): Resolved {
  const base: CreatureInput = { name: c?.name ?? m.name.trim(), count };
  if (c) base.path = c.path;
  let input = base;
  let from: XpFrom = "unknown";
  let cr: number | undefined;
  let xpNow: number | undefined;
  if (c && (c.xp !== undefined || c.cr !== undefined)) {
    input = { ...base };
    if (c.xp !== undefined) input.xp = c.xp;
    if (c.cr !== undefined) input.cr = c.cr;
    from = "published";
    cr = c.cr;
    xpNow = c.xp ?? (cr === undefined ? undefined : xpForCr(cr));
  } else if (m.cr !== undefined && m.cr.trim() !== "") {
    input = { ...base, cr: m.cr };
    from = "typed";
    cr = parseCr(m.cr);
    xpNow = cr === undefined ? undefined : xpForCr(cr);
  } else if (c?.estimate?.estimate) {
    input = { ...base, estimate: c.estimate.estimate };
    from = "estimate";
    cr = c.estimate.estimate.cr;
    xpNow = xpForCr(cr);
  }
  if (!m.inLair) return { input, from, lair: false };

  // The lair XP is the DM's own number, else one CR step above the CR in use, never below the XP
  // in use. With no higher figure the line keeps its normal XP and the lair driver says so.
  const typed = validXp(m.lairXp);
  const step = cr === undefined ? undefined : nextCrXp(cr);
  const derived = step !== undefined && xpNow !== undefined && step > xpNow ? step : undefined;
  const lairXp = typed ?? derived;
  if (lairXp === undefined) return { input, from, lair: false };
  // Keep the CR beside the XP, so the high CR warning and the crowd drivers still see it.
  const withCr: CreatureInput = { ...input, xp: lairXp };
  if (cr !== undefined) withCr.cr = cr;
  delete withCr.estimate;
  return { input: withCr, from: from === "unknown" ? "lair-xp" : from, lair: true };
}

function tiltDriver(conditions: readonly Condition[]): Driver[] {
  const n = conditions.length;
  if (n === 0) return [];
  const count = (f: Favours) => conditions.filter((c) => c.favours === f).length;
  const [monsters, party, both] = [count("monsters"), count("party"), count("both")];
  return [
    {
      id: "terrain-tilt",
      severity: "info",
      summary: "Terrain and hazards tilt the fight",
      reason: `Of your ${n} terrain and hazard entries, ${monsters} favour the monsters, ${party} favour the characters and ${both} favour both sides. The number does not count the ones without XP: the SRD gives no XP for them.`,
      numbers: { entries: n, monsters, party, both },
      source: "engine",
    },
  ];
}

/** Rate the build. Pure and total. */
export function readBuild(state: BuilderState, catalog: readonly CatalogCreature[]): BuildRead {
  const party = state.party.filter((p) => p.in).map((p) => ({ name: p.name, level: p.level }));
  const found = state.monsters.map((m) => findInCatalog(catalog, m.name));
  const resolved = state.monsters.map((m, i) => resolveLine(m, found[i], wholeCount(m.count)));
  // A row with no name, text or XP adds nothing.
  const conditions = state.conditions.filter((c) => !isBlankCondition(c));
  const extras: EncounterExtra[] = conditions.map((c, i) => {
    const xp = validXp(c.xp);
    const who =
      c.favours === "monsters"
        ? "Favours the monsters."
        : c.favours === "party"
          ? "Favours the characters."
          : "Favours both sides.";
    const extra: EncounterExtra = {
      id: `condition-${i + 1}`,
      label: c.name.trim() || "Terrain or hazard",
      kind: "environment",
      reasons: [
        ...(c.text && c.text.trim() !== "" ? [c.text.trim()] : []),
        who,
        xp !== undefined ? `Your number: ${xp} XP.` : "No XP is counted: the SRD gives none.",
      ],
    };
    if (xp !== undefined) extra.xp = xp;
    return extra;
  });

  const lairNoXp = state.monsters.filter(
    (m, i) => m.inLair && !resolved[i]?.lair && found[i] !== undefined,
  );
  // With the lair XP counted the engine no longer sees an estimate, so say it here.
  const estimatedLair = state.monsters.filter(
    (_, i) => resolved[i]?.lair === true && resolved[i]?.from === "estimate",
  );
  const rating = rateEncounter(
    { party, creatures: resolved.map((r) => r.input), extras },
    {
      driverRules: [
        () => tiltDriver(conditions),
        () =>
          estimatedLair.length === 0
            ? []
            : [
                {
                  id: "estimated-lair-cr",
                  severity: "info",
                  summary: "Lair XP rests on an estimated CR",
                  reason: `${estimatedLair.map((m) => m.name).join(", ")} ${estimatedLair.length === 1 ? "has" : "have"} no published challenge rating. The lair XP is counted from the estimated CR, which is not published.`,
                  numbers: { creatures: estimatedLair.length },
                  source: "engine",
                  creatures: estimatedLair.map((m) => m.name),
                },
              ],
        () =>
          lairNoXp.length === 0
            ? []
            : [
                {
                  id: "lair",
                  severity: "caution",
                  summary: "Fights in the lair",
                  reason: `${lairNoXp.map((m) => m.name).join(", ")} fight${lairNoXp.length === 1 ? "s" : ""} in the lair and ${lairNoXp.length === 1 ? "is" : "are"} still counted at normal XP. Lair actions add to what the creature can do.`,
                  numbers: { creatures: lairNoXp.length },
                  source: "engine",
                  creatures: lairNoXp.map((m) => m.name),
                },
              ],
        () => {
          const changed = state.monsters
            .map((m, i) => ({ m, c: found[i] }))
            .filter(({ m, c }) => m.hp !== undefined && m.hp !== c?.statHp);
          if (changed.length === 0) return [];
          return [
            {
              id: "adjusted-hp",
              severity: "info",
              summary: "HP differs from the stat block",
              reason: `${changed.map(({ m }) => m.name).join(", ")} ${changed.length === 1 ? "has" : "have"} HP changed from the stat block. XP and the band do not change.`,
              numbers: { creatures: changed.length },
              source: "engine",
              creatures: changed.map(({ m }) => m.name),
            },
          ];
        },
      ],
    },
  );
  // The engine prefixes a DM's own entry with "Extra:". On this screen the entry's name is enough.
  rating.drivers = rating.drivers.map((d) =>
    d.id === "extra" && typeof d.numbers.label === "string"
      ? { ...d, summary: d.numbers.label }
      : d,
  );

  const lines: LineRead[] = rating.creatures.map((rc, i) => {
    const m = state.monsters[i];
    const c = found[i];
    const r = resolved[i];
    const line: LineRead = {
      name: rc.name,
      count: rc.count,
      xpTotal: rc.xpTotal,
      from: rc.xpSource === "unknown" ? "unknown" : (r?.from ?? "unknown"),
    };
    if (r?.lair) line.lair = true;
    if (rc.cr !== undefined) line.cr = rc.cr;
    else if (m?.cr !== undefined) {
      const typed = parseCr(m.cr);
      if (typed !== undefined && xpForCr(typed) !== undefined) line.cr = typed;
    }
    if (rc.xpEach !== undefined) line.xpEach = rc.xpEach;
    if (c?.statHp !== undefined) line.statHp = c.statHp;
    const hpEach = m?.hp ?? c?.statHp;
    if (hpEach !== undefined) line.hpEach = hpEach;
    if (c) line.creature = c;
    return line;
  });

  const read: BuildRead = {
    rating,
    lines,
    enemyCount: lines.reduce((sum, l) => sum + l.count, 0),
    offTarget: 0,
  };
  if (lines.length > 0 && lines.every((l) => l.hpEach !== undefined)) {
    read.totalHp = lines.reduce((sum, l) => sum + (l.hpEach ?? 0) * l.count, 0);
  }
  if (rating.party.size > 0) {
    const window = targetWindow(rating.party.budget, state.aim);
    read.target = window;
    if (rating.totalXp <= window.above) read.offTarget = rating.totalXp - window.above - 1;
    else if (rating.totalXp > window.upTo) read.offTarget = rating.totalXp - window.upTo;
  }
  return read;
}
