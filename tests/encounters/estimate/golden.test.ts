import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL } from "../../../src/core/encounters/estimate";
import { CR_LADDER } from "../../../src/core/encounters/estimate/curves";
import {
  compare,
  leaveOneOut,
  summarize,
  type SrdRecord,
} from "../../../src/core/encounters/estimate/evaluate";
import { estimateFromFeatures } from "../../../src/core/encounters/estimate/model";

/**
 * Golden cases from the System Reference Document 5.2.1 (CC-BY-4.0). The numbers file holds only
 * numbers read from its stat blocks (see docs/research/data and scripts/srd-fit). Every estimate
 * here is out of sample: the tables are refitted without the creature being checked.
 */
interface Row extends SrdRecord {
  actionTypes: string[][];
}
const data = JSON.parse(readFileSync("docs/research/data/srd-5.2.1-numbers.json", "utf8")) as {
  records: Row[];
};
const records = data.records;
const types = new Map(records.map((r) => [r.name, r.actionTypes]));
const loo = leaveOneOut(records, types);
const byName = new Map(loo.map((c) => [c.name, c]));

describe("the SRD dataset", () => {
  it("has the 330 stat blocks and every CR is on the ladder", () => {
    expect(records).toHaveLength(330);
    for (const r of records) expect(CR_LADDER).toContain(r.cr);
    expect(Math.min(...records.map((r) => r.cr))).toBe(0);
    expect(Math.max(...records.map((r) => r.cr))).toBe(30);
  });
});

describe("golden creatures: published CR against the out-of-sample estimate", () => {
  // [name, published CR, accepted distance in ladder steps]. One step is the width between
  // neighbouring CRs (0, 1/8, 1/4, 1/2, 1, 2, ...). Most are within 1; the ones given 2 are
  // a fire giant, a vampire and the lich and ancient dragon, where the SRD has few creatures per CR.
  const golden: [string, number, number][] = [
    ["Rat", 0, 0],
    ["Zombie", 0.25, 0],
    ["Goblin Warrior", 0.25, 0],
    ["Wolf", 0.25, 0],
    ["Bandit", 0.125, 0],
    ["Giant Spider", 1, 1],
    ["Ogre", 2, 0],
    ["Ankheg", 2, 0],
    ["Basilisk", 3, 0],
    ["Manticore", 3, 0],
    ["Owlbear", 3, 0],
    ["Troll", 5, 0],
    ["Gladiator", 5, 0],
    ["Hill Giant", 5, 0],
    ["Mage", 6, 0],
    ["Young White Dragon", 6, 0],
    ["Wyvern", 6, 1],
    ["Stone Giant", 7, 1],
    ["Frost Giant", 8, 1],
    ["Cloud Giant", 9, 1],
    ["Fire Giant", 9, 2],
    ["Aboleth", 10, 0],
    ["Roc", 11, 1],
    ["Archmage", 12, 1],
    ["Vampire", 13, 2],
    ["Storm Giant", 13, 1],
    ["Purple Worm", 15, 0],
    ["Adult Red Dragon", 17, 1],
    ["Pit Fiend", 20, 1],
    ["Lich", 21, 2],
    ["Ancient Red Dragon", 24, 2],
    ["Tarrasque", 30, 0],
  ];

  it.each(golden)("%s (CR %s) is within %s steps", (name, published, tolerance) => {
    const c = byName.get(name);
    expect(c, `${name} has an estimate`).toBeDefined();
    expect(c?.published).toBe(published);
    expect(c?.steps).toBeLessThanOrEqual(tolerance);
  });

  it("covers CR 0 to 30 with at least 30 named creatures", () => {
    expect(golden.length).toBeGreaterThanOrEqual(30);
    expect(Math.min(...golden.map((g) => g[1]))).toBe(0);
    expect(Math.max(...golden.map((g) => g[1]))).toBe(30);
  });
});

describe("accuracy over all 330 SRD creatures, out of sample", () => {
  const s = summarize(loo);
  it("estimates every creature", () => {
    expect(s.count).toBe(330);
  });
  it("is exact for more than half and within one step for at least 85%", () => {
    expect(s.withinSteps[0] / s.count).toBeGreaterThan(0.55);
    expect(s.withinSteps[1] / s.count).toBeGreaterThanOrEqual(0.85);
    expect(s.withinSteps[3] / s.count).toBeGreaterThanOrEqual(0.95);
  });
  it("is off by less than three quarters of a step on average, with little bias", () => {
    expect(s.meanSteps).toBeLessThan(0.75);
    expect(Math.abs(s.bias)).toBeLessThan(0.4);
  });
});

describe("known misses, recorded so a change is noticed", () => {
  // The estimate is blind to what the stat block only describes in prose. These are the
  // largest misses; docs/research/2026-12-31-homebrew-cr-evidence.md explains each.
  it.each([
    ["Balor", 19, "death throes, teleport and a fiery aura are not valued"],
    ["Mummy Lord", 15, "spellcasting and legendary resistance are not valued"],
    ["Hydra", 8, "attacks as many times as it has heads"],
    ["Kraken", 23, "innate spellcasting is not valued"],
  ])("%s (CR %s) stays at least 3 steps low: %s", (name, published, _why) => {
    const c = byName.get(name);
    expect(c?.published).toBe(published);
    expect(c!.estimated).toBeLessThan(published);
    expect(c!.steps).toBeGreaterThanOrEqual(3);
  });
});

describe("lair estimate on creatures with legendary actions", () => {
  const withLair = records.filter((r) => r.lairCr !== undefined);
  it("has the SRD's published lair CRs to compare with", () => {
    expect(withLair.length).toBeGreaterThanOrEqual(25);
  });
  it("never rates the lair below the creature itself", () => {
    for (const r of withLair) {
      const e = estimateFromFeatures(r.features, DEFAULT_MODEL);
      if (e.lairCr !== undefined && e.cr !== undefined) {
        expect(e.lairCr, r.name).toBeGreaterThanOrEqual(e.cr);
      }
    }
  });
  it("gives the lair a CR for creatures whose stat block states lair uses", () => {
    const adult = records.find((r) => r.name === "Adult Red Dragon")!;
    const e = estimateFromFeatures(adult.features, DEFAULT_MODEL);
    expect(e.lairCr).toBeDefined();
    expect(compare(adult, DEFAULT_MODEL)).toBeDefined();
  });
});
