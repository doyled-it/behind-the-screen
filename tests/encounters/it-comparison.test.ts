import { describe, expect, it } from "vitest";
import { rateEncounter } from "../../src/core/encounters/rate";
import type { Band, CreatureInput, EncounterRating } from "../../src/core/encounters/types";

/**
 * Where our rating differs from Initiative Tracker's. See
 * docs/research/2026-12-25-encounter-rating-comparison.md for the reasons.
 *
 * The `it` values are what Initiative Tracker 13.2.1 (commit e3b7e08) returned for the same input.
 * They were recorded on 2026-12-25 by running its `dnd5e-55` calculator (the 2024 budget) and its
 * `dnd5e` calculator (the 2014 rules, which are its default) in a scratch directory. None of its
 * code is in this repository. A label of `throws` means the calculator raised an error.
 */
type ItLabel = "Trivial" | "Low" | "Moderate" | "High" | "throws";

interface Case {
  id: string;
  levels: number[];
  creatures: CreatureInput[];
  it55: ItLabel;
  it55Xp?: number;
  it2014: string;
  ours: { band: Band; totalXp: number };
  /** True when the 2024 band IT shows is not the band we give. */
  differs: boolean;
}

const c = (name: string, cr: unknown, count: number): CreatureInput => ({ name, cr, count });
const party = (...levels: number[]) => levels.map((level) => ({ level }));

const CASES: Case[] = [
  // Floor reading against the SRD's ceiling reading. IT shows the highest band whose budget is at or
  // below the XP. The SRD spends a budget "without going over", so XP up to a budget is that band.
  {
    id: "srd-ex1-rats",
    levels: [1, 1, 1, 1],
    creatures: [c("Giant Rat", "1/8", 6)], // 6 x 25 = 150 against Low 200
    it55: "Trivial",
    it55Xp: 150,
    it2014: "Hard",
    ours: { band: "low", totalXp: 150 },
    differs: true,
  },
  {
    id: "srd-ex1-bugbear",
    levels: [1, 1, 1, 1],
    creatures: [c("Bugbear Warrior", "1", 1)], // 200 = Low exactly
    it55: "Low",
    it55Xp: 200,
    it2014: "Medium",
    ours: { band: "low", totalXp: 200 },
    differs: false,
  },
  {
    id: "srd-ex2-druids-stirges",
    levels: [3, 3, 3, 3, 3],
    creatures: [c("Druid", "2", 2), c("Stirge", "1/8", 9)], // 900 + 225 = 1,125 = Moderate exactly
    it55: "Moderate",
    it55Xp: 1125,
    it2014: "Deadly",
    ours: { band: "moderate", totalXp: 1125 },
    differs: false,
  },
  {
    id: "srd-ex2-wight",
    levels: [3, 3, 3, 3, 3],
    creatures: [c("Wight", "3", 1), c("Warhorse Skeleton", "1/2", 1), c("Skeleton", "1/4", 6)], // 700 + 100 + 300
    it55: "Low", // 1,100 is under Moderate 1,125, so a floor reading says Low. The SRD says Moderate.
    it55Xp: 1100,
    it2014: "Deadly",
    ours: { band: "moderate", totalXp: 1100 },
    differs: true,
  },
  {
    id: "srd-ex3-dragons",
    levels: [15, 15, 15, 15, 15, 15],
    creatures: [c("Adult Red Dragon", "17", 2), c("Fire Giant", "9", 2)], // 36,000 + 10,000 = 46,000
    it55: "Moderate", // High is 46,800, so 46,000 is under it. The SRD calls this High.
    it55Xp: 46000,
    it2014: "Deadly",
    ours: { band: "high", totalXp: 46000 },
    differs: true,
  },
  {
    id: "exactly-low",
    levels: [3, 3, 3, 3],
    creatures: [{ name: "A", xp: 600 }], // Low is 4 x 150 = 600
    it55: "Low",
    it55Xp: 600,
    it2014: "Medium",
    ours: { band: "low", totalXp: 600 },
    differs: false,
  },
  {
    id: "over-low-by-one",
    levels: [3, 3, 3, 3],
    creatures: [{ name: "A", xp: 601 }],
    it55: "Low",
    it55Xp: 601,
    it2014: "Medium",
    ours: { band: "moderate", totalXp: 601 },
    differs: true,
  },
  {
    id: "report-twelve-quarter",
    levels: [3, 3, 4],
    creatures: [c("A", "1/4", 12)], // 600 against Low 550, Moderate 825
    it55: "Low",
    it55Xp: 600,
    it2014: "Deadly",
    ours: { band: "moderate", totalXp: 600 },
    differs: true,
  },
  // The trivial band.
  {
    id: "report-two-quarter",
    levels: [3, 3, 4],
    creatures: [c("A", "1/4", 2)], // 100 is under half of Low 550
    it55: "Trivial",
    it55Xp: 100,
    it2014: "Trivial",
    ours: { band: "trivial", totalXp: 100 },
    differs: false,
  },
  {
    id: "under-low-over-half",
    levels: [3, 3, 3, 3],
    creatures: [{ name: "A", xp: 400 }], // under Low 600, over half of it (300)
    it55: "Trivial",
    it55Xp: 400,
    it2014: "Easy",
    ours: { band: "low", totalXp: 400 },
    differs: true,
  },
  // IT has no band above High.
  {
    id: "far-over-high",
    levels: [1, 1, 1, 1],
    creatures: [c("Goblin", "1/4", 12)], // 600 against High 400
    it55: "High",
    it55Xp: 600,
    it2014: "Deadly",
    ours: { band: "beyond-high", totalXp: 600 },
    differs: false, // both show "High"; ours also says it is beyond it
  },
  {
    id: "powerful-creature",
    levels: [1, 1, 1, 1],
    creatures: [c("Ogre", "2", 1)], // 450 against High 400, and CR 2 is above party level 1
    it55: "High",
    it55Xp: 450,
    it2014: "Deadly",
    ours: { band: "beyond-high", totalXp: 450 },
    differs: false,
  },
  // CR 0, missing CR, unreadable CR and CR written as text.
  {
    id: "cr-zero",
    levels: [3, 3, 3, 3],
    creatures: [c("Rat", "0", 3)],
    it55: "Trivial",
    it55Xp: 0,
    it2014: "Trivial",
    ours: { band: "trivial", totalXp: 30 },
    differs: false,
  },
  {
    id: "missing-cr",
    levels: [3, 3, 3, 3],
    creatures: [{ name: "Mystery", count: 1 }],
    it55: "Trivial",
    it55Xp: 0,
    it2014: "Trivial",
    ours: { band: "unrated", totalXp: 0 },
    differs: true,
  },
  {
    id: "unreadable-cr",
    levels: [3, 3, 3, 3],
    creatures: [c("Odd", 0.3, 1)],
    it55: "Trivial",
    it55Xp: 0,
    it2014: "Trivial",
    ours: { band: "unrated", totalXp: 0 },
    differs: true,
  },
  {
    id: "text-cr",
    levels: [3, 3, 3, 3],
    creatures: [c("Text", "2 (450 XP)", 1)],
    it55: "Trivial",
    it55Xp: 0,
    it2014: "Trivial",
    ours: { band: "low", totalXp: 450 },
    differs: true,
  },
  // Party edge cases.
  {
    id: "fractional-level",
    levels: [3.5],
    creatures: [c("A", "1", 1)],
    it55: "throws", // TypeError: thresholds for level 3.5 are undefined
    it2014: "Deadly",
    ours: { band: "moderate", totalXp: 200 }, // level 3 counts: Low 150, Moderate 225
    differs: true,
  },
  {
    id: "level-over-20",
    levels: [25],
    creatures: [c("A", "10", 1)],
    it55: "Trivial",
    it55Xp: 5900,
    it2014: "Hard",
    ours: { band: "low", totalXp: 5900 }, // level 20: Low 6,400, half is 3,200
    differs: true,
  },
  {
    id: "no-party",
    levels: [],
    creatures: [c("A", "1", 2)],
    it55: "Trivial",
    it55Xp: 400,
    it2014: "Deadly",
    ours: { band: "unrated", totalXp: 400 },
    differs: true,
  },
  {
    id: "mixed-levels",
    levels: [1, 5, 20],
    creatures: [{ name: "A", xp: 6950 }], // Low 50 + 500 + 6,400 = 6,950 exactly
    it55: "Low",
    it55Xp: 6950,
    it2014: "Medium",
    ours: { band: "low", totalXp: 6950 },
    differs: false,
  },
  {
    id: "xp-over-cr",
    levels: [3, 3, 3, 3],
    creatures: [{ name: "A", cr: "5", xp: 7 }],
    it55: "Trivial",
    it55Xp: 7,
    it2014: "Trivial",
    ours: { band: "trivial", totalXp: 7 },
    differs: false,
  },
];

const IT_TO_OURS: Record<ItLabel, Band | "throws"> = {
  Trivial: "trivial",
  Low: "low",
  Moderate: "moderate",
  High: "high",
  throws: "throws",
};

function rate(testCase: Case): EncounterRating {
  return rateEncounter({ party: party(...testCase.levels), creatures: testCase.creatures });
}

describe("rating against Initiative Tracker 13.2.1", () => {
  for (const testCase of CASES) {
    it(`${testCase.id}: ours is ${testCase.ours.band} at ${testCase.ours.totalXp} XP`, () => {
      const r = rate(testCase);
      expect(r.band).toBe(testCase.ours.band);
      expect(r.totalXp).toBe(testCase.ours.totalXp);
      // IT's label, mapped to our band names (beyond-high shows as High in IT, since it has no
      // band above High), differs exactly when the case says it does.
      const shown: Band | "throws" = IT_TO_OURS[testCase.it55];
      const ourShown: Band = r.band === "beyond-high" ? "high" : r.band;
      expect(shown !== ourShown).toBe(testCase.differs);
    });
  }

  it("records IT's XP total for every case where it computes one", () => {
    for (const testCase of CASES) {
      if (testCase.it55 === "throws") continue;
      expect(testCase.it55Xp, testCase.id).toBeTypeOf("number");
    }
  });

  describe("differences that are not a band", () => {
    it("IT counts CR 0 as 0 XP, silently; we count 10 and warn", () => {
      const r = rate(CASES.find((x) => x.id === "cr-zero")!);
      expect(r.totalXp).toBe(30);
      expect(r.warnings.map((w) => w.code)).toContain("cr-zero-xp-assumed");
    });

    it("IT counts a missing, unreadable or text CR as 0 XP, silently; we mark the rating incomplete", () => {
      for (const id of ["missing-cr", "unreadable-cr"]) {
        const r = rate(CASES.find((x) => x.id === id)!);
        expect(r.complete, id).toBe(false);
        expect(r.warnings.length, id).toBeGreaterThan(0);
      }
      expect(rate(CASES.find((x) => x.id === "text-cr")!).complete).toBe(true);
    });

    it("IT throws on a fractional level; we round down and warn", () => {
      const r = rate(CASES.find((x) => x.id === "fractional-level")!);
      expect(r.warnings.map((w) => w.code)).toContain("level-adjusted");
    });

    it("IT shows a band with no party; we are unrated and warn", () => {
      const r = rate(CASES.find((x) => x.id === "no-party")!);
      expect(r.warnings.map((w) => w.code)).toContain("no-party");
    });

    it("IT's default 2014 rules rate the SRD's own Moderate example Deadly (a x3 count multiplier)", () => {
      // 11 creatures give a x3 multiplier for five characters: 1,125 x 3 = 3,375 against Deadly 2,000.
      const testCase = CASES.find((x) => x.id === "srd-ex2-druids-stirges")!;
      expect(testCase.it2014).toBe("Deadly");
      expect(rate(testCase).band).toBe("moderate");
    });

    it("IT has no reasons; we report the creature drivers for the same input", () => {
      const goblins = rate(CASES.find((x) => x.id === "far-over-high")!);
      const ogre = rate(CASES.find((x) => x.id === "powerful-creature")!);
      expect(goblins.drivers.map((d) => d.id)).toContain("many-creatures"); // 12 creatures, 4 characters
      expect(ogre.drivers.map((d) => d.id)).toContain("powerful-creature"); // CR 2 over level 1
    });
  });
});
