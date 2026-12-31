import type { CrEstimate } from "../types";
import { hit, invert, snapToLadder, valueAt } from "./curves";
import type { CrTables } from "./fit";
import type { Defenses } from "./read";

/** What the estimate is built from: the tables and the share of damage each type carries. */
export interface Model {
  tables: CrTables;
  /** Share of the party's damage by type; sums to 1. */
  weights: Record<string, number>;
}

/** The numbers read from one creature. Plain data, so a dataset can store it. */
export interface Features {
  hp?: number;
  ac?: number;
  defenses: Defenses;
  /** Damage per round over three rounds, every attack assumed to hit. Absent with no readable action. */
  dpr?: number;
  /** The part of `dpr` that comes from attack rolls, and from save effects. */
  attackDpr: number;
  saveDpr: number;
  /** Damage-weighted attack bonus and save DC. */
  toHit?: number;
  dc?: number;
  /** Legendary action damage added to every round, and the same with the in-lair extra use. */
  legendaryDpr: number;
  legendaryLairDpr: number;
  legendaryChosen: string[];
  /** The best lair action's damage, once a round. */
  lairDpr: number;
  /** Rules the estimate does not value, found on the creature. */
  notCounted: string[];
  assumptions: string[];
}

export interface ReasonItem {
  id: string;
  label: string;
  reason: string;
  numbers: Record<string, number | string>;
}

export interface HomebrewEstimate {
  cr?: number;
  defensiveCr?: number;
  offensiveCr?: number;
  /** The CR when fought in its lair. Present only with legendary or lair actions. */
  lairCr?: number;
  reasoning: ReasonItem[];
  assumptions: string[];
  /** For `CreatureInput.estimate`. Absent when no CR could be estimated. */
  estimate?: CrEstimate;
}

/** The most the party's damage can be cut or raised by resistances and vulnerabilities. */
export const DEFENSE_FACTOR_MAX = 2;
export const DEFENSE_FACTOR_MIN = 0.5;
/** Words that mark a resistance that only applies to nonmagical attacks; it counts half. */
export const NONMAGICAL_SHARE = 0.5;
/** A gap between defensive and offensive CR at or above this adds a balance item. */
export const BALANCE_GAP = 3;

const r1 = (n: number): number => Math.round(n * 10) / 10;
const r2 = (n: number): number => Math.round(n * 100) / 100;

function crText(cr: number): string {
  return cr === 0.125 ? "1/8" : cr === 0.25 ? "1/4" : cr === 0.5 ? "1/2" : String(r1(cr));
}

/** Multiplier on hit points from damage defenses. Above 1 means the creature is tougher. */
export function defenseFactor(
  defenses: Defenses,
  weights: Record<string, number>,
): { factor: number; reduction: number; ignored: string[] } {
  let reduction = 0;
  const ignored: string[] = [];
  const share = (type: string): number => weights[type] ?? 0;
  const nonmagical = new Set(defenses.nonmagicalOnly);
  const k = (type: string): number => (nonmagical.has(type) ? NONMAGICAL_SHARE : 1);
  for (const t of defenses.resist) {
    if (t in weights) reduction += 0.5 * k(t) * share(t);
    else ignored.push(t);
  }
  for (const t of defenses.immune) {
    if (t in weights) reduction += k(t) * share(t);
    else ignored.push(t);
  }
  for (const t of defenses.vulnerable) {
    if (t in weights) reduction -= share(t);
    else ignored.push(t);
  }
  const raw = reduction >= 1 ? Number.POSITIVE_INFINITY : 1 / (1 - reduction);
  return {
    factor: Math.min(DEFENSE_FACTOR_MAX, Math.max(DEFENSE_FACTOR_MIN, raw)),
    reduction,
    ignored,
  };
}

interface Half {
  cr: number;
  items: ReasonItem[];
}

function defence(f: Features, m: Model): Half | undefined {
  const { tables, weights } = m;
  if (f.hp === undefined) return undefined;
  const items: ReasonItem[] = [];
  const d = defenseFactor(f.defenses, weights);
  const ehp = f.hp * d.factor;
  const cr0 = invert(tables.hp, ehp, true);
  const hasDefenses =
    f.defenses.resist.length + f.defenses.immune.length + f.defenses.vulnerable.length > 0;
  items.push({
    id: "defense-hp",
    label: "Effective hit points",
    reason: hasDefenses
      ? `${f.hp} hit points, times ${r2(d.factor)} for its damage resistances, immunities and vulnerabilities, make ${r1(ehp)} effective hit points. That is what a creature of CR ${crText(r1(cr0))} has.`
      : `${f.hp} hit points are what a creature of CR ${crText(r1(cr0))} has. It has no resistances, immunities or vulnerabilities.`,
    numbers: {
      hp: f.hp,
      defenseFactor: r2(d.factor),
      effectiveHp: r1(ehp),
      crFromHp: r1(cr0),
    },
  });
  const expectedAc = valueAt(tables.ac, cr0);
  const partyBonus = valueAt(tables.toHit, cr0);
  const ac = f.ac ?? expectedAc;
  const pExpected = hit(partyBonus, expectedAc);
  const pActual = hit(partyBonus, ac);
  const ehp2 = ehp * (pExpected / pActual);
  const cr = invert(tables.hp, ehp2, true);
  items.push({
    id: "defense-ac",
    label: "Effective armor class",
    reason:
      f.ac === undefined
        ? `No armor class was readable, so the table value for CR ${crText(r1(cr0))} (${r1(expectedAc)}) is assumed and it changes nothing.`
        : `Armor class ${f.ac} against the ${r1(expectedAc)} typical at CR ${crText(r1(cr0))}: a party attacking at +${r1(partyBonus)} hits ${Math.round(pActual * 100)}% of the time instead of ${Math.round(pExpected * 100)}%. That makes ${r1(ehp)} hit points count as ${r1(ehp2)}, so the defensive CR is ${crText(r1(cr))}.`,
    numbers: {
      ac: f.ac ?? "assumed",
      expectedAc: r1(expectedAc),
      partyHitChance: r2(pActual),
      expectedHitChance: r2(pExpected),
      effectiveHp: r1(ehp2),
      defensiveCr: r1(cr),
    },
  });
  return { cr, items };
}

function offence(f: Features, m: Model, lair: boolean): Half | undefined {
  const { tables } = m;
  if (f.dpr === undefined) return undefined;
  const items: ReasonItem[] = [];
  const legendary = lair ? f.legendaryLairDpr : f.legendaryDpr;
  const raw = f.dpr + legendary + (lair ? f.lairDpr : 0);
  const cr1 = invert(tables.dpr, raw, true);
  const expectedAc = valueAt(tables.ac, cr1);
  const expectedBonus = valueAt(tables.toHit, cr1);
  const pExpected = hit(expectedBonus, expectedAc);
  const attackPart = f.attackDpr + legendary + (lair ? f.lairDpr : 0);
  const total = attackPart + f.saveDpr;
  const attackShare = total > 0 ? attackPart / total : 1;
  const pAttack = f.toHit === undefined ? pExpected : hit(f.toHit, expectedAc);
  const expectedDc = valueAt(tables.dc, cr1);
  const pSave =
    f.dc === undefined
      ? pExpected
      : Math.min(0.95, Math.max(0.05, pExpected + 0.05 * (f.dc - expectedDc)));
  const accuracy = attackShare * (pAttack / pExpected) + (1 - attackShare) * (pSave / pExpected);
  const adjusted = raw * accuracy;
  const cr = invert(tables.dpr, adjusted, true);
  const tag = lair ? "-lair" : "";
  items.push({
    id: `offense-dpr${tag}`,
    label: lair ? "Damage per round in the lair" : "Damage per round over three rounds",
    reason: `Its actions deal ${r1(f.dpr)} damage a round on average over three rounds if every attack hits${legendary > 0 ? `, plus ${r1(legendary)} from legendary actions` : ""}${lair && f.lairDpr > 0 ? `, plus ${r1(f.lairDpr)} from a lair action` : ""}. That is ${r1(raw)} a round, what a creature of CR ${crText(r1(cr1))} deals.`,
    numbers: {
      damagePerRound: r1(f.dpr),
      legendaryPerRound: r1(legendary),
      lairActionPerRound: lair ? r1(f.lairDpr) : 0,
      totalPerRound: r1(raw),
      crFromDamage: r1(cr1),
    },
  });
  items.push({
    id: `offense-accuracy${tag}`,
    label: "Attack bonus and save DC",
    reason: `${f.toHit === undefined ? "No attack roll was found. " : `Attack bonus +${r1(f.toHit)} against the +${r1(expectedBonus)} typical at CR ${crText(r1(cr1))}. `}${f.dc === undefined ? "" : `Save DC ${r1(f.dc)} against the ${r1(expectedDc)} typical. `}Weighted by where its damage comes from (${Math.round(attackShare * 100)}% attack rolls), its damage counts as ${r1(adjusted)} a round, so the offensive CR is ${crText(r1(cr))}.`,
    numbers: {
      toHit: f.toHit ?? "none",
      dc: f.dc ?? "none",
      attackShare: r2(attackShare),
      accuracyFactor: r2(accuracy),
      adjustedPerRound: r1(adjusted),
      offensiveCr: r1(cr),
    },
  });
  return { cr, items };
}

/** The estimate for one creature's features, against one model. Never throws. */
export function estimateFromFeatures(f: Features, m: Model): HomebrewEstimate {
  const assumptions = [...f.assumptions];
  const reasoning: ReasonItem[] = [];
  const def = defence(f, m);
  const off = offence(f, m, false);
  if (def) reasoning.push(...def.items);
  if (off) reasoning.push(...off.items);

  if (f.legendaryChosen.length > 0 && f.legendaryDpr > 0) {
    reasoning.push({
      id: "legendary",
      label: "Legendary actions",
      reason: `Its legendary actions (${f.legendaryChosen.join(", ")}) add ${r1(f.legendaryDpr)} damage to every round, since they fall on the party's turns.`,
      numbers: { legendaryPerRound: r1(f.legendaryDpr), actions: f.legendaryChosen.join(", ") },
    });
  }
  const hasLair = f.lairDpr > 0 || f.legendaryLairDpr > f.legendaryDpr;
  const lairOff = hasLair ? offence(f, m, true) : undefined;
  if (lairOff) {
    reasoning.push(...lairOff.items.slice(0, 1));
  }

  let cr: number | undefined;
  if (def && off) {
    cr = snapToLadder((def.cr + off.cr) / 2);
    if (Math.abs(def.cr - off.cr) >= BALANCE_GAP) {
      reasoning.push({
        id: "balance",
        label: "Lopsided",
        reason: `Its defensive CR (${crText(r1(def.cr))}) and offensive CR (${crText(r1(off.cr))}) are ${r1(Math.abs(def.cr - off.cr))} apart, so the average hides how it plays. It is a ${def.cr > off.cr ? "tank that hits softly" : "glass cannon"}.`,
        numbers: { defensiveCr: r1(def.cr), offensiveCr: r1(off.cr) },
      });
    }
  } else if (def || off) {
    cr = snapToLadder((def ?? off)?.cr ?? 0);
    assumptions.push(
      def
        ? "No readable attack or save, so the CR rests on its defenses alone."
        : "No hit points were readable, so the CR rests on its offense alone.",
    );
  } else {
    assumptions.push("There are no hit points and no readable actions, so no CR was estimated.");
  }

  for (const note of f.notCounted) {
    reasoning.push({ id: "not-counted", label: "Not counted", reason: note, numbers: {} });
  }
  for (const a of assumptions) {
    reasoning.push({ id: "assumption", label: "Assumed", reason: a, numbers: {} });
  }

  const result: HomebrewEstimate = { reasoning, assumptions };
  if (cr !== undefined) result.cr = cr;
  if (def) result.defensiveCr = def.cr;
  if (off) result.offensiveCr = off.cr;
  // A lair only adds actions, so it never lowers the CR. The floor guards against the accuracy
  // adjustment, which is read at a different table row once the lair adds damage.
  if (lairOff && def) {
    const lair = snapToLadder((def.cr + lairOff.cr) / 2);
    result.lairCr = cr === undefined ? lair : Math.max(cr, lair);
  }
  if (cr !== undefined) {
    const head =
      def && off
        ? `Estimated, not published: CR ${crText(cr)} (defensive ${crText(r1(def.cr))}, offensive ${crText(r1(off.cr))}).`
        : `Estimated, not published: CR ${crText(cr)}, from one half only.`;
    result.estimate = {
      cr,
      reasoning: [head, ...reasoning.map((i) => `${i.label}: ${i.reason}`)],
    };
  }
  return result;
}
