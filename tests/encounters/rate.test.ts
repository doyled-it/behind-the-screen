import { describe, expect, it } from "vitest";
import { bandFor, noteDifficultyFor, rateEncounter } from "../../src/core/encounters/rate";
import { SRD_ATTRIBUTION } from "../../src/core/encounters/srd";
import type { Driver, EncounterInput } from "../../src/core/encounters/types";

const level = (n: number, size = 1) => Array.from({ length: size }, () => ({ level: n }));
const xp = (n: number) => ({ name: "Thing", xp: n });
const codes = (r: ReturnType<typeof rateEncounter>) => r.warnings.map((w) => w.code);

describe("party budget", () => {
  it("sums each character's own row for a mixed party", () => {
    const r = rateEncounter({
      party: [{ level: 1 }, { level: 5 }, { level: 20 }],
      creatures: [xp(100)],
    });
    // Low 50 + 500 + 6,400; Moderate 75 + 750 + 13,200; High 100 + 1,100 + 22,000
    expect(r.party.budget).toEqual({ low: 6950, moderate: 14025, high: 23200 });
    expect(r.party.levels).toEqual([1, 5, 20]);
    expect(r.party.partyLevel).toBe(8); // floor(26 / 3)
    expect(r.party.minLevel).toBe(1);
    expect(r.party.maxLevel).toBe(20);
    expect(r.party.size).toBe(3);
  });

  it("reads numeric-string levels", () => {
    const r = rateEncounter({ party: [{ level: "3" }], creatures: [xp(1)] });
    expect(r.party.budget).toEqual({ low: 150, moderate: 225, high: 400 });
  });

  it("rounds a fractional level down without throwing, and warns", () => {
    const r = rateEncounter({ party: [{ name: "Aria", level: 3.5 }], creatures: [xp(1)] });
    expect(r.party.levels).toEqual([3]);
    expect(codes(r)).toContain("level-adjusted");
  });

  it("caps a level above 20 and warns", () => {
    const r = rateEncounter({ party: [{ level: 21 }], creatures: [xp(1)] });
    expect(r.party.levels).toEqual([20]);
    expect(codes(r)).toContain("level-adjusted");
  });

  it("leaves out a character with no usable level, and warns", () => {
    const r = rateEncounter({
      party: [{ name: "Aria", level: 3 }, { name: "Bo", level: undefined }, { level: "x" }],
      creatures: [xp(1)],
    });
    expect(r.party.size).toBe(1);
    expect(r.warnings.filter((w) => w.code === "pc-no-level").map((w) => w.subject)).toEqual([
      "Bo",
      undefined,
    ]);
  });
});

describe("band", () => {
  // Four level 3 characters: Low 600, Moderate 900, High 1,600.
  const rate = (total: number) => rateEncounter({ party: level(3, 4), creatures: [xp(total)] });

  it("puts an encounter exactly at a budget in that band, and one more XP in the next", () => {
    expect(rate(600).band).toBe("low");
    expect(rate(601).band).toBe("moderate");
    expect(rate(900).band).toBe("moderate");
    expect(rate(901).band).toBe("high");
    expect(rate(1600).band).toBe("high");
    expect(rate(1601).band).toBe("beyond-high");
  });

  it("is trivial under half the Low budget", () => {
    expect(rate(299).band).toBe("trivial"); // half of 600 is 300
    expect(rate(300).band).toBe("low");
  });

  it("is unrated with no XP, with the XP still reported", () => {
    const r = rateEncounter({ party: level(3, 4), creatures: [] });
    expect(r.band).toBe("unrated");
    expect(r.totalXp).toBe(0);
    expect(r.noteDifficulty).toBeUndefined();
  });

  it("is unrated with no party, and warns", () => {
    const r = rateEncounter({ party: [], creatures: [xp(500)] });
    expect(r.band).toBe("unrated");
    expect(r.totalXp).toBe(500);
    expect(codes(r)).toContain("no-party");
  });

  it("is unrated when no character has a usable level", () => {
    const r = rateEncounter({ party: [{ level: "x" }], creatures: [xp(500)] });
    expect(r.band).toBe("unrated");
    expect(codes(r)).toEqual(expect.arrayContaining(["no-party", "pc-no-level"]));
  });

  it("gives the distance to the next band", () => {
    expect(rate(100).xpToNextBand).toBe(200); // trivial to low at 300
    expect(rate(100).nextBand).toBe("low");
    expect(rate(500).xpToNextBand).toBe(101); // low to moderate at 601
    expect(rate(1601).nextBand).toBeUndefined();
    expect(rate(1601).xpToNextBand).toBeUndefined();
  });

  it("exposes bandFor and noteDifficultyFor", () => {
    const budget = { low: 600, moderate: 900, high: 1600 };
    expect(bandFor(900, budget, true)).toBe("moderate");
    expect(bandFor(900, budget, false)).toBe("unrated");
    expect(noteDifficultyFor("beyond-high")).toBe("high");
    expect(noteDifficultyFor("trivial")).toBe("trivial");
    expect(noteDifficultyFor("low")).toBe("low");
    expect(noteDifficultyFor("unrated")).toBeUndefined();
  });

  it("sets noteDifficulty on the rating", () => {
    expect(rate(1700).noteDifficulty).toBe("high");
    expect(rate(700).noteDifficulty).toBe("moderate");
  });
});

describe("creature XP", () => {
  const rateOne = (c: EncounterInput["creatures"][number]) =>
    rateEncounter({ party: level(3, 4), creatures: [c] });

  it("uses the table XP for a fractional CR, as a number or text", () => {
    expect(rateOne({ name: "A", cr: "1/4", count: 2 }).totalXp).toBe(100);
    expect(rateOne({ name: "A", cr: 0.125, count: 4 }).totalXp).toBe(100);
  });

  it("lets an explicit xp win over cr, and accepts numeric text", () => {
    const r = rateOne({ name: "A", cr: 5, xp: 7 });
    expect(r.totalXp).toBe(7);
    expect(r.creatures[0]?.xpSource).toBe("xp");
    expect(rateOne({ name: "A", xp: "50" }).totalXp).toBe(50);
  });

  it("counts CR 0 as 10 XP and says so", () => {
    const r = rateOne({ name: "Rat", cr: 0, count: 3 });
    expect(r.totalXp).toBe(30);
    expect(r.creatures[0]?.xpSource).toBe("cr-zero-assumed");
    expect(codes(r)).toContain("cr-zero-xp-assumed");
  });

  it("counts CR 0 with an explicit xp of 0 as 0, with no warning", () => {
    const r = rateOne({ name: "Figurine", cr: 0, xp: 0 });
    expect(r.totalXp).toBe(0);
    expect(codes(r)).not.toContain("cr-zero-xp-assumed");
  });

  it("marks a creature with no cr or xp unknown, counts 0 and makes the rating incomplete", () => {
    const r = rateOne({ name: "Mystery" });
    expect(r.creatures[0]?.xpSource).toBe("unknown");
    expect(r.totalXp).toBe(0);
    expect(r.complete).toBe(false);
    expect(codes(r)).toContain("missing-cr");
  });

  it("marks an unreadable cr unknown with its own code", () => {
    const r = rateOne({ name: "Odd", cr: 0.3 });
    expect(r.complete).toBe(false);
    expect(codes(r)).toContain("unreadable-cr");
    expect(codes(r)).not.toContain("missing-cr");
  });

  it("is complete when every creature is known", () => {
    expect(rateOne({ name: "A", cr: 1 }).complete).toBe(true);
  });

  it("uses an estimate only when there is no xp and no cr", () => {
    const estimate = { cr: 3, reasoning: ["Offence is about CR 4.", "Defence is about CR 2."] };
    const r = rateOne({ name: "Homebrew", estimate });
    expect(r.totalXp).toBe(700);
    expect(r.creatures[0]).toMatchObject({
      xpSource: "estimate",
      cr: 3,
      estimateReasoning: estimate.reasoning,
    });
    expect(rateOne({ name: "Homebrew", cr: 1, estimate }).totalXp).toBe(200);
    expect(rateOne({ name: "Homebrew", xp: 10, estimate }).totalXp).toBe(10);
  });

  describe("count", () => {
    it("treats a missing count as 1", () => {
      expect(rateOne({ name: "A", cr: 1 }).creatures[0]?.count).toBe(1);
    });

    it("lets a count of 0 remove a creature without a warning", () => {
      const r = rateOne({ name: "A", cr: 1, count: 0 });
      expect(r.totalXp).toBe(0);
      expect(codes(r)).not.toContain("bad-count");
    });

    it.each([-2, NaN, Infinity, "2" as unknown as number])("treats %j as 1 and warns", (count) => {
      const r = rateOne({ name: "A", cr: 1, count });
      expect(r.creatures[0]?.count).toBe(1);
      expect(r.totalXp).toBe(200);
      expect(codes(r)).toContain("bad-count");
    });

    it("rounds a fractional count down and warns", () => {
      const r = rateOne({ name: "A", cr: 1, count: 2.7 });
      expect(r.creatures[0]?.count).toBe(2);
      expect(codes(r)).toContain("bad-count");
    });
  });
});

describe("extras and driver rules", () => {
  it("adds an extra's XP and keeps the extra", () => {
    const extra = { id: "pit", label: "Spiked pit", kind: "hazard" as const, xp: 100 };
    const r = rateEncounter({ party: level(3, 4), creatures: [xp(200)], extras: [extra] });
    expect(r.creatureXp).toBe(200);
    expect(r.extraXp).toBe(100);
    expect(r.totalXp).toBe(300);
    expect(r.extras).toEqual([extra]);
  });

  it("counts an extra with no xp as 0 without a warning", () => {
    const r = rateEncounter({
      party: level(3, 4),
      creatures: [xp(200)],
      extras: [{ id: "fog", label: "Fog", kind: "environment" }],
    });
    expect(r.extraXp).toBe(0);
    expect(codes(r)).not.toContain("bad-extra");
  });

  it("ignores a negative or non-finite extra xp and warns", () => {
    const r = rateEncounter({
      party: level(3, 4),
      creatures: [xp(200)],
      extras: [
        { id: "a", label: "A", kind: "other", xp: -5 },
        { id: "b", label: "B", kind: "other", xp: NaN },
      ],
    });
    expect(r.extraXp).toBe(0);
    expect(codes(r).filter((c) => c === "bad-extra")).toHaveLength(2);
  });

  it("appends the drivers of each driver rule, over the rated context", () => {
    const seen: string[] = [];
    const driver: Driver = {
      id: "custom",
      severity: "info",
      summary: "Custom",
      reason: "A rule from the builder.",
      numbers: {},
      source: "engine",
    };
    const r = rateEncounter(
      { party: level(3, 4), creatures: [xp(700)] },
      {
        driverRules: [
          (context) => {
            seen.push(context.band, String(context.totalXp));
            return [driver];
          },
        ],
      },
    );
    expect(seen).toEqual(["moderate", "700"]);
    expect(r.drivers.at(-1)).toEqual(driver);
  });
});

describe("rating shape", () => {
  it("carries the SRD attribution", () => {
    expect(rateEncounter({ party: [], creatures: [] }).attribution).toBe(SRD_ATTRIBUTION);
  });
});
