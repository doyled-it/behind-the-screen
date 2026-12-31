import { formatCr } from "./cr";
import type { Band, Driver, RatedCreature, RatingContext } from "./types";

/** More creatures than this many per character raises the many-creatures driver. */
export const MANY_CREATURES_PER_CHARACTER = 2;
/** More distinct stat blocks than this raises the stat-block-count driver. */
export const MAX_STAT_BLOCKS = 3;

const LOW_CR_AT_OR_BELOW = 0.25;

const percent = (part: number, whole: number): string =>
  whole > 0 ? `${Math.round((part / whole) * 100)}%` : "0%";

const BAND_NAME: Record<Band, string> = {
  unrated: "unrated",
  trivial: "trivial",
  low: "low",
  moderate: "moderate",
  high: "high",
  "beyond-high": "beyond high",
};

/** The XP at which the band after the context's band begins, using the same values as rate.ts. */
function nextBandEnter(
  band: Band,
  low: number,
  moderate: number,
  high: number,
): number | undefined {
  switch (band) {
    case "trivial":
      return Math.ceil(low * 0.5);
    case "low":
      return low + 1;
    case "moderate":
      return moderate + 1;
    case "high":
      return high + 1;
    default:
      return undefined;
  }
}

function xpVsBudget(context: RatingContext): Driver {
  const { totalXp, band } = context;
  const { low, moderate, high } = context.party.budget;
  const numbers: Driver["numbers"] = {
    totalXp,
    low,
    moderate,
    high,
    shareOfLow: percent(totalXp, low),
    shareOfModerate: percent(totalXp, moderate),
    shareOfHigh: percent(totalXp, high),
  };
  const enter = nextBandEnter(band, low, moderate, high);
  if (enter !== undefined) numbers.xpToNextBand = enter - totalXp;
  return {
    id: "xp-vs-budget",
    severity: "info",
    summary: `${totalXp} XP against the party budget`,
    reason: `The encounter is worth ${totalXp} XP, which rates ${BAND_NAME[band]}. The party budget is ${low} for Low, ${moderate} for Moderate and ${high} for High, so the encounter is ${numbers.shareOfLow} of Low, ${numbers.shareOfModerate} of Moderate and ${numbers.shareOfHigh} of High.`,
    numbers,
    source: "srd",
    section: "Combat Encounter Difficulty",
    dial: "xp",
  };
}

function manyCreatures(context: RatingContext, count: number): Driver | undefined {
  const size = context.party.size;
  const limit = MANY_CREATURES_PER_CHARACTER * size;
  if (count <= limit) return undefined;
  const lowCr = context.creatures
    .filter((c) => c.cr !== undefined && c.cr <= LOW_CR_AT_OR_BELOW)
    .reduce((sum, c) => sum + c.count, 0);
  const lowLevels = context.party.levels.some((l) => l <= 2);
  return {
    id: "many-creatures",
    severity: lowLevels ? "warning" : "caution",
    summary: "Many creatures for this party",
    reason: `There are ${count} creatures for ${size} characters, over the limit of ${limit} (two per character), and ${lowCr} of them are CR 1/4 or lower. A lucky run of hits across a large group can hurt more than the budget suggests, and fragile creatures help the party.${lowLevels ? " This matters most at levels 1 and 2." : ""}`,
    numbers: { creatures: count, partySize: size, limit, lowCr },
    source: "srd",
    section: "Troubleshooting: Many Creatures",
    dial: "creature-count",
  };
}

function powerfulCreatures(context: RatingContext): Driver[] {
  const { partyLevel, minLevel, levels } = context.party;
  if (partyLevel === undefined || minLevel === undefined) return [];
  const out: Driver[] = [];
  for (const c of context.creatures) {
    if (c.cr === undefined) continue;
    const above = c.cr > partyLevel;
    if (!above && !(c.cr > minLevel)) continue;
    const belowCr = levels.filter((l) => l < c.cr!).length;
    const cr = formatCr(c.cr);
    out.push({
      id: "powerful-creature",
      severity: above ? "warning" : "info",
      summary: `${c.name} is a high CR for the party`,
      reason: above
        ? `${c.name} is CR ${cr}, above the party level of ${partyLevel}. ${belowCr} of ${levels.length} characters are below that level, and a creature this strong can take a character down quickly.`
        : `${c.name} is CR ${cr}, within the party level of ${partyLevel} but above the lowest character level of ${minLevel}. ${belowCr} of ${levels.length} characters are below that level, so the weaker ones face a strong creature.`,
      numbers: { cr, partyLevel, belowCr },
      source: "srd",
      section: "Troubleshooting: Powerful Creatures",
      creatures: [c.name],
      dial: "creature-cr",
    });
  }
  return out;
}

function statBlocks(creatures: RatedCreature[]): Driver | undefined {
  const seen = new Map<string, string>();
  for (const c of creatures) {
    if (c.count < 1) continue;
    const key = c.name.trim().toLowerCase();
    if (!seen.has(key)) seen.set(key, c.name.trim());
  }
  if (seen.size <= MAX_STAT_BLOCKS) return undefined;
  const names = [...seen.values()];
  return {
    id: "stat-block-count",
    severity: "caution",
    summary: "Many different stat blocks",
    reason: `The encounter uses ${names.length} different stat blocks (${names.join(", ")}), more than ${MAX_STAT_BLOCKS}. Running that many at once is hard to track at the table.`,
    numbers: { statBlocks: names.length, limit: MAX_STAT_BLOCKS },
    source: "srd",
    section: "Troubleshooting: Number of Stat Blocks",
    creatures: names,
    dial: "stat-blocks",
  };
}

/** The built-in drivers of a rating, in a fixed order. */
export function buildDrivers(context: RatingContext): Driver[] {
  const drivers: Driver[] = [];
  const { party, creatures } = context;
  const hasParty = party.size > 0;
  const count = creatures.reduce((sum, c) => sum + c.count, 0);

  if (hasParty) {
    drivers.push(xpVsBudget(context));
    const many = manyCreatures(context, count);
    if (many) drivers.push(many);
    drivers.push(...powerfulCreatures(context));
    const blocks = statBlocks(creatures);
    if (blocks) drivers.push(blocks);

    const crZero = creatures.filter((c) => c.cr === 0).reduce((sum, c) => sum + c.count, 0);
    if (crZero > party.size) {
      drivers.push({
        id: "cr-zero-crowd",
        severity: "caution",
        summary: "More CR 0 creatures than characters",
        reason: `There are ${crZero} CR 0 creatures for ${party.size} characters. The SRD advises using CR 0 creatures sparingly and using a swarm instead of a crowd of them.`,
        numbers: { crZero, partySize: party.size },
        source: "engine",
        dial: "creature-count",
      });
    }

    if (context.band === "trivial") {
      const { low } = party.budget;
      drivers.push({
        id: "under-budget",
        severity: "info",
        summary: "Well under the Low budget",
        reason: `The encounter is worth ${context.totalXp} XP, only ${percent(context.totalXp, low)} of the ${low} XP Low budget, so it is unlikely to cost the party much.`,
        numbers: { totalXp: context.totalXp, low, shareOfLow: percent(context.totalXp, low) },
        source: "engine",
        dial: "xp",
      });
    }

    if (party.minLevel !== party.maxLevel) {
      const mean = party.levels.reduce((a, b) => a + b, 0) / party.levels.length;
      drivers.push({
        id: "party-spread",
        severity: "info",
        summary: "Characters differ in level",
        reason: `Character levels run from ${party.minLevel} to ${party.maxLevel}, with a mean of ${mean.toFixed(1)}. The budget adds each character's own row, and CR checks use the party level of ${party.partyLevel}.`,
        numbers: {
          minLevel: party.minLevel!,
          maxLevel: party.maxLevel!,
          meanLevel: mean.toFixed(1),
          partyLevel: party.partyLevel!,
        },
        source: "engine",
      });
    }
  }

  const estimated = creatures.filter((c) => c.xpSource === "estimate");
  if (estimated.length > 0) {
    const estimatedXp = estimated.reduce((sum, c) => sum + c.xpTotal, 0);
    const lines = estimated.map((c) =>
      `${c.name}: ${(c.estimateReasoning ?? []).join(" ")}`.trim(),
    );
    drivers.push({
      id: "estimated-cr",
      severity: "info",
      summary: "Some CRs are estimated",
      reason: `${estimated.length} creature${estimated.length === 1 ? " uses" : "s use"} an estimated CR, worth ${estimatedXp} XP, ${percent(estimatedXp, context.totalXp)} of the total. ${lines.join(" ")}`,
      numbers: {
        estimated: estimated.length,
        estimatedXp,
        shareOfTotal: percent(estimatedXp, context.totalXp),
      },
      source: "engine",
      creatures: estimated.map((c) => c.name),
      dial: "creature-cr",
    });
  }

  for (const extra of context.extras) {
    const reasons = extra.reasons ?? [];
    drivers.push({
      id: "extra",
      severity: "info",
      summary: `Extra: ${extra.label}`,
      reason:
        reasons.length > 0
          ? reasons.join(" ")
          : `${extra.label} is an extra of kind ${extra.kind} added to the encounter.`,
      numbers: { xp: extra.xp ?? 0, kind: extra.kind, label: extra.label },
      source: "engine",
      dial: "xp",
    });
  }
  return drivers;
}
