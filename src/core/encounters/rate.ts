import { parseCr, xpForCr } from "./cr";
import { buildDrivers } from "./drivers";
import { normalizeLevel } from "./levels";
import { CR_ZERO_XP_DEFAULT, SRD_ATTRIBUTION, TRIVIAL_BELOW_RATIO, budgetForLevel } from "./srd";
import type {
  Band,
  Budget,
  CreatureInput,
  EncounterExtra,
  EncounterInput,
  EncounterRating,
  NoteDifficulty,
  PartyCharacter,
  PartySummary,
  RateOptions,
  RatedCreature,
  RatingWarning,
} from "./types";

/**
 * The band for an encounter's total XP. Follows the SRD: the budget is a ceiling, so the band is
 * the lowest whose party budget covers the XP. Under half the Low budget it is `trivial` (an engine
 * band, not an SRD one). With no XP or no party it is `unrated`.
 */
export function bandFor(totalXp: number, budget: Budget, hasParty: boolean): Band {
  if (!hasParty || totalXp <= 0) return "unrated";
  if (totalXp < budget.low * TRIVIAL_BELOW_RATIO) return "trivial";
  if (totalXp <= budget.low) return "low";
  if (totalXp <= budget.moderate) return "moderate";
  if (totalXp <= budget.high) return "high";
  return "beyond-high";
}

/** The `bts-difficulty` value for a band. `beyond-high` is `high`; `unrated` has no value. */
export function noteDifficultyFor(band: Band): NoteDifficulty | undefined {
  if (band === "unrated") return undefined;
  return band === "beyond-high" ? "high" : band;
}

const NEXT: Partial<Record<Band, Band>> = {
  trivial: "low",
  low: "moderate",
  moderate: "high",
  high: "beyond-high",
};

/** The least XP that puts an encounter in the band after `band`. */
function enterXp(band: Band, budget: Budget): number | undefined {
  switch (band) {
    case "trivial":
      return Math.ceil(budget.low * TRIVIAL_BELOW_RATIO);
    case "low":
      return budget.low + 1;
    case "moderate":
      return budget.moderate + 1;
    case "high":
      return budget.high + 1;
    default:
      return undefined;
  }
}

function summarizeParty(input: EncounterInput["party"], warnings: RatingWarning[]): PartySummary {
  const characters: PartyCharacter[] = [];
  const budget: Budget = { low: 0, moderate: 0, high: 0 };
  for (const member of input) {
    const subject = member.name;
    const normalized = normalizeLevel(member.level);
    if (!normalized) {
      warnings.push({
        code: "pc-no-level",
        message: `${subject ?? "A character"} has no usable level, so is left out of the party.`,
        ...(subject !== undefined && { subject }),
      });
      continue;
    }
    if (normalized.adjusted) {
      warnings.push({
        code: "level-adjusted",
        message: `${subject ?? "A character"}'s level ${String(member.level)} counts as ${normalized.level} (${
          normalized.adjusted === "rounded" ? "rounded down" : "the SRD table stops at 20"
        }).`,
        ...(subject !== undefined && { subject }),
      });
    }
    const row = budgetForLevel(normalized.level);
    budget.low += row.low;
    budget.moderate += row.moderate;
    budget.high += row.high;
    characters.push({
      ...(subject !== undefined && { name: subject }),
      level: normalized.level,
      budget: row,
    });
  }
  const levels = characters.map((c) => c.level);
  const party: PartySummary = { size: levels.length, levels, budget, characters };
  if (levels.length > 0) {
    party.partyLevel = Math.floor(levels.reduce((a, b) => a + b, 0) / levels.length);
    party.minLevel = Math.min(...levels);
    party.maxLevel = Math.max(...levels);
  }
  return party;
}

function readXp(value: unknown): number | undefined {
  let n: number | undefined;
  if (typeof value === "number") n = value;
  else if (typeof value === "string" && value.trim() !== "") n = Number(value);
  return n !== undefined && Number.isFinite(n) && n >= 0 ? n : undefined;
}

function readCount(raw: number | undefined, name: string, warnings: RatingWarning[]): number {
  if (raw === undefined) return 1;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
    if (!Number.isInteger(raw)) {
      warnings.push({
        code: "bad-count",
        message: `${name} has a count of ${raw}, which counts as ${Math.floor(raw)}.`,
        subject: name,
      });
    }
    return Math.floor(raw);
  }
  warnings.push({
    code: "bad-count",
    message: `${name} has a count of ${String(raw)}, which is not a number of at least 0. It counts as 1.`,
    subject: name,
  });
  return 1;
}

function rateCreature(input: CreatureInput, warnings: RatingWarning[]): RatedCreature {
  const name = input.name;
  const count = readCount(input.count, name, warnings);
  const base = { name, count, ...(input.path !== undefined && { path: input.path }) };
  const done = (
    xpEach: number,
    xpSource: RatedCreature["xpSource"],
    cr?: number,
  ): RatedCreature => ({
    ...base,
    ...(cr !== undefined && { cr }),
    xpEach,
    xpTotal: xpEach * count,
    xpSource,
  });

  const explicit = readXp(input.xp);
  const cr = parseCr(input.cr);
  if (explicit !== undefined) return done(explicit, "xp", cr);
  if (cr === 0) {
    warnings.push({
      code: "cr-zero-xp-assumed",
      message: `${name} is CR 0 with no xp. The SRD table says 0 or 10 XP; ${CR_ZERO_XP_DEFAULT} is used. Add xp to the creature note to set it.`,
      subject: name,
    });
    return done(CR_ZERO_XP_DEFAULT, "cr-zero-assumed", 0);
  }
  if (cr !== undefined) return done(xpForCr(cr) ?? 0, "cr", cr);
  const crWritten = input.cr !== undefined && input.cr !== null && input.cr !== "";
  if (!crWritten && input.estimate) {
    const estimatedXp = xpForCr(input.estimate.cr);
    if (estimatedXp !== undefined) {
      return {
        ...done(estimatedXp, "estimate", input.estimate.cr),
        estimateReasoning: [...input.estimate.reasoning],
      };
    }
  }
  warnings.push(
    crWritten
      ? {
          code: "unreadable-cr",
          message: `${name} has a CR of ${String(input.cr)}, which is not a challenge rating in the SRD table. It counts as 0 XP.`,
          subject: name,
        }
      : {
          code: "missing-cr",
          message: `${name} has no cr or xp. It counts as 0 XP, so the rating is a lower bound.`,
          subject: name,
        },
  );
  return { ...base, xpTotal: 0, xpSource: "unknown" };
}

function extraXp(extras: EncounterExtra[], warnings: RatingWarning[]): number {
  let total = 0;
  for (const extra of extras) {
    if (extra.xp === undefined) continue;
    const value = readXp(extra.xp);
    if (value === undefined) {
      warnings.push({
        code: "bad-extra",
        message: `${extra.label} has an XP of ${String(extra.xp)}, which is not a number of at least 0. It counts as 0.`,
        subject: extra.id,
      });
    } else {
      total += value;
    }
  }
  return total;
}

/**
 * Rate an encounter against the SRD 5.2.1 XP budget. Pure and total: bad input becomes a warning,
 * never an exception.
 */
export function rateEncounter(input: EncounterInput, options: RateOptions = {}): EncounterRating {
  const warnings: RatingWarning[] = [];
  const party = summarizeParty(input.party, warnings);
  if (party.size === 0) {
    warnings.push({
      code: "no-party",
      message: "There is no party with a level, so the encounter cannot be rated.",
    });
  }
  const creatures = input.creatures.map((c) => rateCreature(c, warnings));
  const extras = input.extras ?? [];
  const creatureXp = creatures.reduce((sum, c) => sum + c.xpTotal, 0);
  const extraXpTotal = extraXp(extras, warnings);
  const totalXp = creatureXp + extraXpTotal;
  const band = bandFor(totalXp, party.budget, party.size > 0);

  const rating: EncounterRating = {
    band,
    totalXp,
    creatureXp,
    extraXp: extraXpTotal,
    party,
    creatures,
    extras,
    drivers: [],
    warnings,
    complete: creatures.every((c) => c.xpSource !== "unknown"),
    attribution: SRD_ATTRIBUTION,
  };
  const noteDifficulty = noteDifficultyFor(band);
  if (noteDifficulty) rating.noteDifficulty = noteDifficulty;
  const nextBand = NEXT[band];
  const enter = enterXp(band, party.budget);
  if (nextBand && enter !== undefined) {
    rating.nextBand = nextBand;
    rating.xpToNextBand = enter - totalXp;
  }

  const context = { party, creatures, extras, creatureXp, extraXp: extraXpTotal, totalXp, band };
  rating.drivers = [
    ...buildDrivers(context),
    ...(options.driverRules ?? []).flatMap((rule) => rule(context)),
  ];
  return rating;
}
