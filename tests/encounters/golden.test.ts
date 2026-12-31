import { describe, expect, it } from "vitest";
import { rateEncounter } from "../../src/core/encounters/rate";
import type { CreatureInput } from "../../src/core/encounters/types";

const party = (level: number, size: number) => Array.from({ length: size }, () => ({ level }));
const creature = (name: string, cr: number, count = 1): CreatureInput => ({ name, cr, count });

// Worked examples from the SRD 5.2.1, "Combat Encounters" (document page 202). The creature CRs
// follow from the XP each example gives: 200 = CR 1, 100 = CR 1/2, 25 = CR 1/8, 450 = CR 2,
// 700 = CR 3, 50 = CR 1/4, 18,000 = CR 17, 5,000 = CR 9.
describe("SRD worked examples", () => {
  describe("Example 1: a low-difficulty encounter for four level 1 characters", () => {
    // Budget: 50 x 4 = 200 XP.
    it("1 Bugbear Warrior (200 XP) is Low and spends the whole budget", () => {
      const r = rateEncounter({ party: party(1, 4), creatures: [creature("Bugbear Warrior", 1)] });
      expect(r.party.budget.low).toBe(200);
      expect(r.totalXp).toBe(200);
      expect(r.band).toBe("low");
    });

    it("2 Giant Wasps (100 XP each) is 200 XP and Low", () => {
      const r = rateEncounter({ party: party(1, 4), creatures: [creature("Giant Wasp", 0.5, 2)] });
      expect(r.totalXp).toBe(200);
      expect(r.band).toBe("low");
    });

    it("6 Giant Rats (25 XP each) is 150 XP and Low, with 50 XP unspent", () => {
      const r = rateEncounter({ party: party(1, 4), creatures: [creature("Giant Rat", 0.125, 6)] });
      expect(r.totalXp).toBe(150); // 6 x 25
      expect(r.band).toBe("low"); // 150 is 75% of 200, so over the half-budget trivial line
    });
  });

  describe("Example 2: a moderate-difficulty encounter for five level 3 characters", () => {
    // Budget: 225 x 5 = 1,125 XP Moderate; Low is 150 x 5 = 750; High is 400 x 5 = 2,000.
    it("2 Druids and 9 Stirges is 1,125 XP and Moderate", () => {
      const r = rateEncounter({
        party: party(3, 5),
        creatures: [creature("Druid", 2, 2), creature("Stirge", 0.125, 9)],
      });
      expect(r.party.budget).toEqual({ low: 750, moderate: 1125, high: 2000 });
      expect(r.totalXp).toBe(1125); // 2 x 450 + 9 x 25 = 900 + 225
      expect(r.band).toBe("moderate");
      expect(r.nextBand).toBe("high");
      expect(r.xpToNextBand).toBe(1); // 1,126 would be High
    });

    it("1 Wight, 1 Warhorse Skeleton and 6 Skeletons is 1,100 XP and Moderate", () => {
      const r = rateEncounter({
        party: party(3, 5),
        creatures: [
          creature("Wight", 3),
          creature("Warhorse Skeleton", 0.5),
          creature("Skeleton", 0.25, 6),
        ],
      });
      expect(r.totalXp).toBe(1100); // 700 + 100 + 6 x 50
      // A floor reading (highest budget at or below the XP) would say Low here, since
      // 1,100 is over Low (750) and under Moderate (1,125). The SRD calls this Moderate.
      expect(r.band).toBe("moderate");
      expect(r.xpToNextBand).toBe(26);
    });
  });

  describe("Example 3: a high-difficulty encounter for six level 15 characters", () => {
    // Budget: 7,800 x 6 = 46,800 XP.
    it("2 Adult Red Dragons and 2 Fire Giants is 46,000 XP and High", () => {
      const r = rateEncounter({
        party: party(15, 6),
        creatures: [creature("Adult Red Dragon", 17, 2), creature("Fire Giant", 9, 2)],
      });
      expect(r.party.budget.high).toBe(46800);
      expect(r.totalXp).toBe(46000); // 2 x 18,000 + 2 x 5,000
      expect(r.band).toBe("high");
      expect(r.nextBand).toBe("beyond-high");
      expect(r.xpToNextBand).toBe(801); // 46,801 would be beyond High
    });
  });
});

// The SRD says a single monster generally presents a low-difficulty challenge for a party of four
// characters whose level equals the monster's CR. The tables agree for level 1 and levels 5 to 20.
// They do not for levels 2 to 4, where the monster's XP is over four times the Low budget:
//   level 2: CR 2 is 450 XP against 4 x 100 = 400
//   level 3: CR 3 is 700 XP against 4 x 150 = 600
//   level 4: CR 4 is 1,100 XP against 4 x 250 = 1,000
// Levels 17, 18 and 19 are exact ties (18,000, 20,000 and 22,000), which count as Low.
describe("SRD guideline: one monster at CR equal to level, four characters", () => {
  const expected: Record<number, "low" | "moderate"> = {
    1: "low",
    2: "moderate",
    3: "moderate",
    4: "moderate",
  };
  for (let level = 5; level <= 20; level++) expected[level] = "low";

  for (let level = 1; level <= 20; level++) {
    it(`level ${level}`, () => {
      const r = rateEncounter({ party: party(level, 4), creatures: [creature("Monster", level)] });
      expect(r.band).toBe(expected[level]);
    });
  }
});
