import type { Budget } from "./types";

/**
 * Rules data from the System Reference Document 5.2.1. Every number here is read from the SRD
 * itself. Only the two short tables are copied, with no surrounding prose.
 */
export const SRD_ATTRIBUTION =
  "This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the " +
  "Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative " +
  "Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.";

/**
 * XP Budget per Character, by character level. SRD 5.2.1, "Gameplay Toolbox", "Combat Encounters"
 * (document page 202). Index 0 is level 1.
 */
export const XP_BUDGET_PER_CHARACTER: readonly Budget[] = [
  { low: 50, moderate: 75, high: 100 },
  { low: 100, moderate: 150, high: 200 },
  { low: 150, moderate: 225, high: 400 },
  { low: 250, moderate: 375, high: 500 },
  { low: 500, moderate: 750, high: 1100 },
  { low: 600, moderate: 1000, high: 1400 },
  { low: 750, moderate: 1300, high: 1700 },
  { low: 1000, moderate: 1700, high: 2100 },
  { low: 1300, moderate: 2000, high: 2600 },
  { low: 1600, moderate: 2300, high: 3100 },
  { low: 1900, moderate: 2900, high: 4100 },
  { low: 2200, moderate: 3700, high: 4700 },
  { low: 2600, moderate: 4200, high: 5400 },
  { low: 2900, moderate: 4900, high: 6200 },
  { low: 3300, moderate: 5400, high: 7800 },
  { low: 3800, moderate: 6100, high: 9800 },
  { low: 4500, moderate: 7200, high: 11700 },
  { low: 5000, moderate: 8700, high: 14200 },
  { low: 5500, moderate: 10700, high: 17200 },
  { low: 6400, moderate: 13200, high: 22000 },
];

/**
 * Experience Points by Challenge Rating. SRD 5.2.1, "Monsters" (document page 256). The SRD gives
 * CR 0 as "0 or 10"; the table here holds 0 and `CR_ZERO_XP_DEFAULT` covers the rest.
 */
export const XP_BY_CR: ReadonlyArray<readonly [cr: number, xp: number]> = [
  [0, 0],
  [0.125, 25],
  [0.25, 50],
  [0.5, 100],
  [1, 200],
  [2, 450],
  [3, 700],
  [4, 1100],
  [5, 1800],
  [6, 2300],
  [7, 2900],
  [8, 3900],
  [9, 5000],
  [10, 5900],
  [11, 7200],
  [12, 8400],
  [13, 10000],
  [14, 11500],
  [15, 13000],
  [16, 15000],
  [17, 18000],
  [18, 20000],
  [19, 22000],
  [20, 25000],
  [21, 33000],
  [22, 41000],
  [23, 50000],
  [24, 62000],
  [25, 75000],
  [26, 90000],
  [27, 105000],
  [28, 120000],
  [29, 135000],
  [30, 155000],
];

/**
 * XP used for a CR 0 creature that has no `xp` of its own. The SRD table says "0 or 10", and 27 of
 * the 30 CR 0 stat blocks in the SRD say 10. Engine choice, level 1 default, owner to confirm.
 */
export const CR_ZERO_XP_DEFAULT = 10;

/**
 * An encounter under this share of the Low budget is rated `trivial`. Not in the SRD: an engine
 * choice so that one CR 0 creature against a level 20 party does not read "Low". Owner to confirm.
 */
export const TRIVIAL_BELOW_RATIO = 0.5;

/** The party budget for one character of this level. The level must be a whole number 1 to 20. */
export function budgetForLevel(level: number): Budget {
  const row = XP_BUDGET_PER_CHARACTER[level - 1];
  if (!row) throw new RangeError(`No XP budget for level ${level}`);
  return { ...row };
}
