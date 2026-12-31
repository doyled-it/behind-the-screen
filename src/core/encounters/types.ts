/** XP budget for one difficulty band, for one character or summed over a party. */
export interface Budget {
  low: number;
  moderate: number;
  high: number;
}

/**
 * The rating of an encounter. `trivial` and `beyond-high` are not SRD names: `trivial` is an
 * engine band under half the Low budget, `beyond-high` is XP over the High budget.
 */
export type Band = "unrated" | "trivial" | "low" | "moderate" | "high" | "beyond-high";

/** The values the encounter note's `bts-difficulty` key accepts. */
export type NoteDifficulty = "trivial" | "low" | "moderate" | "high";

/** An estimated challenge rating with the reasons for it. Homebrew estimates (#21) supply this. */
export interface CrEstimate {
  cr: number;
  reasoning: string[];
}

export interface CreatureInput {
  name: string;
  /** How many of them. Missing means 1. */
  count?: number;
  /** As written in the note: a number, `"1/4"`, text. Read with `parseCr`. */
  cr?: unknown;
  /** An explicit XP value. It wins over `cr`. */
  xp?: unknown;
  /** Used only when the creature has neither `xp` nor `cr`. */
  estimate?: CrEstimate;
  /** The creature note's path, when it came from the vault. */
  path?: string;
}

export interface PartyMemberInput {
  name?: string;
  /** As written in the note. Read with `normalizeLevel`. */
  level: unknown;
}

/** XP and reasons that do not come from a creature: hazards, environment, lair actions (#22). */
export interface EncounterExtra {
  id: string;
  label: string;
  kind: "hazard" | "environment" | "lair" | "other";
  xp?: number;
  reasons?: string[];
}

export interface EncounterInput {
  party: PartyMemberInput[];
  creatures: CreatureInput[];
  extras?: EncounterExtra[];
}

export type XpSource = "xp" | "cr" | "cr-zero-assumed" | "estimate" | "unknown";

export interface RatedCreature {
  name: string;
  count: number;
  /** The CR used, when there is one. */
  cr?: number;
  /** XP for one creature, when known. */
  xpEach?: number;
  /** `xpEach` times `count`; 0 when unknown. */
  xpTotal: number;
  xpSource: XpSource;
  path?: string;
  /** The estimate's reasons, when `xpSource` is `estimate`. */
  estimateReasoning?: string[];
}

export interface PartyCharacter {
  name?: string;
  level: number;
  budget: Budget;
}

export interface PartySummary {
  /** Characters counted. */
  size: number;
  levels: number[];
  /** The mean level rounded down. Absent with no counted characters. */
  partyLevel?: number;
  minLevel?: number;
  maxLevel?: number;
  /** The party budget per band: each character's own row, summed. */
  budget: Budget;
  characters: PartyCharacter[];
}

export type Severity = "info" | "caution" | "warning";

/** What a driver suggests turning, so a builder can offer a dial. */
export type Dial = "creature-count" | "creature-cr" | "stat-blocks" | "xp";

/** One thing that shapes the rating, with a plain-language reason and the numbers behind it. */
export interface Driver {
  id: string;
  severity: Severity;
  summary: string;
  reason: string;
  numbers: Record<string, number | string>;
  /** `srd` for guidance in the SRD, `engine` for a rule this plugin adds. */
  source: "srd" | "engine";
  /** The SRD section, when `source` is `srd`. */
  section?: string;
  creatures?: string[];
  dial?: Dial;
}

export type WarningCode =
  | "no-party"
  | "pc-no-level"
  | "level-adjusted"
  | "missing-cr"
  | "unreadable-cr"
  | "cr-zero-xp-assumed"
  | "bad-count"
  | "unresolved-creature"
  | "bad-extra";

/** A problem with the input data, as opposed to a driver of the rating. */
export interface RatingWarning {
  code: WarningCode;
  message: string;
  subject?: string;
}

/** What a driver rule sees. */
export interface RatingContext {
  party: PartySummary;
  creatures: RatedCreature[];
  extras: EncounterExtra[];
  creatureXp: number;
  extraXp: number;
  totalXp: number;
  band: Band;
}

/** A rule that adds drivers over the same context the built-in ones use. */
export type DriverRule = (context: RatingContext) => Driver[];

export interface RateOptions {
  driverRules?: DriverRule[];
}

export interface EncounterRating {
  band: Band;
  /** The `bts-difficulty` value for this band. Absent when unrated. */
  noteDifficulty?: NoteDifficulty;
  totalXp: number;
  creatureXp: number;
  extraXp: number;
  party: PartySummary;
  creatures: RatedCreature[];
  extras: EncounterExtra[];
  /** The next band up and the XP still free before it, when there is one. */
  nextBand?: Band;
  xpToNextBand?: number;
  drivers: Driver[];
  warnings: RatingWarning[];
  /** False when some creature's XP is unknown, so the total is a lower bound. */
  complete: boolean;
  attribution: string;
}
