import { describe, expect, it } from "vitest";
import { parseAc, parseDefenses } from "../../../src/core/encounters/estimate/read";

describe("parseAc", () => {
  it("reads numbers, text, arrays and gives up on words", () => {
    expect(parseAc(15)).toBe(15);
    expect(parseAc("15")).toBe(15);
    expect(parseAc("15 (chain mail)")).toBe(15);
    expect(parseAc([{ ac: 17, from: "natural" }])).toBe(17);
    expect(parseAc("fifteen")).toBeUndefined();
    expect(parseAc(undefined)).toBeUndefined();
  });

  it("tolerates odd values", () => {
    expect(parseAc([])).toBeUndefined();
    expect(parseAc(["16 (shield)"])).toBe(16);
    expect(parseAc({ ac: 12 })).toBe(12);
    expect(parseAc(Number.NaN)).toBeUndefined();
    expect(parseAc(null)).toBeUndefined();
  });
});

describe("parseDefenses", () => {
  it("reads nonmagical physical resistance", () => {
    const d = parseDefenses(
      "fire; bludgeoning, piercing, and slashing from nonmagical attacks",
      "",
      "",
    );
    expect(d.resist).toEqual(["fire", "bludgeoning", "piercing", "slashing"]);
    expect(d.nonmagicalOnly).toEqual(["bludgeoning", "piercing", "slashing"]);
    expect(d.immune).toEqual([]);
    expect(d.vulnerable).toEqual([]);
  });

  it("tolerates capitals, arrays, conditions and non-strings", () => {
    const d = parseDefenses(["Cold", "Fire"], "Poison; Blinded, Charmed", "Radiant");
    expect(d).toEqual({
      resist: ["cold", "fire"],
      immune: ["poison"],
      vulnerable: ["radiant"],
      nonmagicalOnly: [],
    });
    const empty = { resist: [], immune: [], vulnerable: [], nonmagicalOnly: [] };
    expect(parseDefenses("", undefined, 5)).toEqual(empty);
    expect(parseDefenses(null, {}, [1, 2])).toEqual(empty);
  });
});
