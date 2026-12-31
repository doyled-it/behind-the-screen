import { legendaryDamage, parseAction, planRounds, type ActionEntry } from "./damage";
import type { Features } from "./model";
import { parseAc, parseDefenses } from "./read";

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** A list of `{ name, desc }` entries from frontmatter. Anything else gives an empty list. */
function entries(value: unknown): ActionEntry[] {
  if (!Array.isArray(value)) return [];
  const out: ActionEntry[] = [];
  for (const item of value) {
    const e = asRecord(item);
    if (typeof e["name"] === "string" || typeof e["desc"] === "string") {
      out.push({
        name: typeof e["name"] === "string" ? e["name"] : "",
        desc: typeof e["desc"] === "string" ? e["desc"] : "",
      });
    }
  }
  return out;
}

function readHp(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : undefined;
  if (typeof value === "string") {
    const m = /^\s*(\d+)/.exec(value);
    return m ? Number(m[1]) : undefined;
  }
  return undefined;
}

const NOT_COUNTED: { test: RegExp; note: string }[] = [
  {
    test: /legendary resistance/i,
    note: "Legendary Resistance is not valued. It makes the creature harder to disable, so treat the defensive CR as a floor.",
  },
  {
    test: /spellcasting|innate spellcasting/i,
    note: "Spellcasting is not valued. Spell damage and control are missing from the offensive CR, so a caster is under-estimated.",
  },
  {
    test: /regenerat/i,
    note: "Regeneration is not valued. It adds effective hit points the estimate does not count.",
  },
  {
    test: /magic resistance/i,
    note: "Magic Resistance is not valued. It helps against spell-casting parties.",
  },
];

/** Read the numbers an estimate needs from a creature note's frontmatter. Never throws. */
export function readFeatures(frontmatter: Record<string, unknown>): Features {
  const fm = asRecord(frontmatter);
  const assumptions: string[] = [];
  const hp = readHp(fm["hp"]);
  if (hp === undefined)
    assumptions.push("No readable hit points, so there is no defensive estimate.");
  const ac = parseAc(fm["ac"]);
  if (ac === undefined && hp !== undefined)
    assumptions.push(
      "No readable armor class, so the typical armor class for its hit points is assumed.",
    );

  const defenses = parseDefenses(
    fm["damage_resistances"],
    fm["damage_immunities"],
    fm["damage_vulnerabilities"],
  );
  const actions = entries(fm["actions"]);
  const plan = planRounds(actions);
  const hasOffense = plan.dpr > 0;
  if (!hasOffense) {
    assumptions.push(
      actions.length === 0
        ? "No actions were found, so there is no offensive estimate."
        : "No action with readable damage was found, so there is no offensive estimate.",
    );
  }
  assumptions.push(...plan.assumptions);

  const legendaryEntries = entries(fm["legendary_actions"]);
  const legendary = legendaryDamage(legendaryEntries, actions);
  const lairLegendary =
    legendary.lairUses !== undefined
      ? legendaryDamage(legendaryEntries, actions, legendary.lairUses)
      : legendary;
  assumptions.push(...legendary.assumptions);

  let lairDpr = 0;
  for (const e of entries(fm["lair_actions"])) lairDpr = Math.max(lairDpr, parseAction(e).damage);

  const traitsAndActions = [...entries(fm["traits"]), ...actions, ...entries(fm["bonus_actions"])];
  const notCounted = NOT_COUNTED.filter((n) =>
    traitsAndActions.some((e) => n.test.test(e.name)),
  ).map((n) => n.note);
  if (
    Array.isArray(fm["spells"]) &&
    fm["spells"].length > 0 &&
    !notCounted.some((n) => /Spellcasting/.test(n))
  )
    notCounted.push(NOT_COUNTED[1]?.note ?? "");

  const features: Features = {
    defenses,
    attackDpr: plan.attackDpr,
    saveDpr: plan.saveDpr,
    legendaryDpr: legendary.perRound,
    legendaryLairDpr: lairLegendary.perRound,
    legendaryChosen: legendary.chosen,
    lairDpr,
    notCounted,
    assumptions,
  };
  if (hp !== undefined) features.hp = hp;
  if (ac !== undefined) features.ac = ac;
  if (hasOffense) features.dpr = plan.dpr;
  if (plan.toHit !== undefined) features.toHit = plan.toHit;
  if (plan.dc !== undefined) features.dc = plan.dc;
  return features;
}
