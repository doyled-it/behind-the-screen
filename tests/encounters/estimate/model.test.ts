import { describe, expect, it } from "vitest";
import { CR_LADDER } from "../../../src/core/encounters/estimate/curves";
import {
  defenseFactor,
  estimateFromFeatures,
  type Features,
  type Model,
} from "../../../src/core/encounters/estimate/model";

// A synthetic model whose numbers are easy to check by hand. HP is 10 * 2^CR and damage per
// round is 5 * 2^CR, so CR 4 is 160 HP and 80 damage a round. AC 12, attack bonus +4, DC 12 at
// every CR, so the typical hit chance is (21 + 4 - 12) / 20 = 0.65.
const model: Model = {
  tables: {
    hp: CR_LADDER.map((cr) => 10 * 2 ** cr),
    ac: CR_LADDER.map(() => 12),
    toHit: CR_LADDER.map(() => 4),
    dc: CR_LADDER.map(() => 12),
    dpr: CR_LADDER.map((cr) => 5 * 2 ** cr),
  },
  weights: { slashing: 0.6, piercing: 0.4 },
};
const none = { resist: [], immune: [], vulnerable: [], nonmagicalOnly: [] };
const base: Features = {
  defenses: none,
  attackDpr: 0,
  saveDpr: 0,
  legendaryDpr: 0,
  legendaryChosen: [],
  legendaryLairDpr: 0,
  lairDpr: 0,
  notCounted: [],
  assumptions: [],
};
const feat = (f: Partial<Features>): Features => ({ ...base, ...f });

describe("defenseFactor", () => {
  it("is 1 with no defenses", () => {
    expect(defenseFactor(none, model.weights).factor).toBe(1);
  });
  it("resisting a type that carries 60% of the damage removes 30%: 1 / (1 - 0.3)", () => {
    const r = defenseFactor({ ...none, resist: ["slashing"] }, model.weights);
    expect(r.factor).toBeCloseTo(1 / 0.7, 10);
  });
  it("counts a nonmagical-only resistance half", () => {
    const r = defenseFactor(
      { ...none, resist: ["slashing"], nonmagicalOnly: ["slashing"] },
      model.weights,
    );
    expect(r.reduction).toBeCloseTo(0.15, 10);
  });
  it("caps at 2 for immunity to everything", () => {
    const r = defenseFactor({ ...none, immune: ["slashing", "piercing"] }, model.weights);
    expect(r.factor).toBe(2);
  });
  it("a vulnerability lowers it, down to 0.5", () => {
    const r = defenseFactor({ ...none, vulnerable: ["slashing"] }, model.weights);
    expect(r.factor).toBeCloseTo(1 / 1.6, 10);
    expect(
      defenseFactor({ ...none, vulnerable: ["slashing", "piercing"] }, model.weights).factor,
    ).toBe(0.5);
  });
  it("lists types it has no weight for", () => {
    expect(defenseFactor({ ...none, resist: ["radiant"] }, model.weights).ignored).toEqual([
      "radiant",
    ]);
  });
});

describe("defensive CR", () => {
  it("is the CR whose HP matches, when AC is typical", () => {
    // 160 HP is CR 4. AC 12 is the table AC, so nothing changes.
    const e = estimateFromFeatures(feat({ hp: 160, ac: 12 }), model);
    expect(e.defensiveCr).toBeCloseTo(4, 6);
  });
  it("raises it for higher AC", () => {
    // Party hits AC 16 on 0.45 instead of 0.65. 160 * 0.65 / 0.45 = 231.11 effective HP.
    // CR = log2(231.11 / 10) = 4.5305.
    const e = estimateFromFeatures(feat({ hp: 160, ac: 16 }), model);
    expect(e.defensiveCr).toBeCloseTo(Math.log2(231.1111 / 10), 3);
  });
  it("raises it for a resistance", () => {
    // 100 HP / 0.7 = 142.857 effective HP; CR = log2(14.2857) = 3.8365.
    const e = estimateFromFeatures(
      feat({ hp: 100, ac: 12, defenses: { ...none, resist: ["slashing"] } }),
      model,
    );
    expect(e.defensiveCr).toBeCloseTo(Math.log2(14.285714), 3);
  });
  it("assumes the table AC when AC is missing and says so", () => {
    const e = estimateFromFeatures(feat({ hp: 160 }), model);
    expect(e.defensiveCr).toBeCloseTo(4, 6);
    expect(e.reasoning.find((i) => i.id === "defense-ac")?.numbers["ac"]).toBe("assumed");
  });
});

describe("offensive CR", () => {
  it("is the CR whose damage matches, when the bonus is typical", () => {
    const e = estimateFromFeatures(feat({ dpr: 80, attackDpr: 80, toHit: 4 }), model);
    expect(e.offensiveCr).toBeCloseTo(4, 6);
  });
  it("raises it for a higher attack bonus", () => {
    // +8 hits AC 12 on 0.85 instead of 0.65: factor 1.3077. 80 * 1.3077 = 104.62; CR = log2(104.62 / 5) = 4.3886.
    const e = estimateFromFeatures(feat({ dpr: 80, attackDpr: 80, toHit: 8 }), model);
    expect(e.offensiveCr).toBeCloseTo(Math.log2((80 * (0.85 / 0.65)) / 5), 3);
  });
  it("treats save damage by DC: each point of DC is 5 percentage points", () => {
    // DC 14 against 12: 0.65 + 0.10 = 0.75, factor 0.75 / 0.65.
    const e = estimateFromFeatures(feat({ dpr: 80, saveDpr: 80, dc: 14 }), model);
    expect(e.offensiveCr).toBeCloseTo(Math.log2((80 * (0.75 / 0.65)) / 5), 3);
  });
  it("adds legendary damage to every round", () => {
    const plain = estimateFromFeatures(feat({ dpr: 80, attackDpr: 80, toHit: 4 }), model);
    const legendary = estimateFromFeatures(
      feat({ dpr: 80, attackDpr: 80, toHit: 4, legendaryDpr: 80, legendaryChosen: ["Tail"] }),
      model,
    );
    // 160 a round is CR 5.
    expect(legendary.offensiveCr).toBeCloseTo(5, 6);
    expect(legendary.offensiveCr).toBeGreaterThan(plain.offensiveCr ?? 99);
    expect(legendary.reasoning.some((i) => i.id === "legendary")).toBe(true);
  });
});

describe("combined", () => {
  const f = feat({ hp: 160, ac: 12, dpr: 80, attackDpr: 80, toHit: 4 });
  it("is the mean of the halves, snapped to the ladder", () => {
    expect(estimateFromFeatures(f, model).cr).toBe(4);
    // CR 2 defense (40 HP) and CR 5 offense (160 damage): mean 3.5 snaps to 4 (nearest, ties up).
    const e = estimateFromFeatures(
      feat({ hp: 40, ac: 12, dpr: 160, attackDpr: 160, toHit: 4 }),
      model,
    );
    expect(e.defensiveCr).toBeCloseTo(2, 6);
    expect(e.offensiveCr).toBeCloseTo(5, 6);
    expect(e.cr).toBe(4);
  });
  it("warns when the halves are three CR or more apart", () => {
    const e = estimateFromFeatures(
      feat({ hp: 10, ac: 12, dpr: 160, attackDpr: 160, toHit: 4 }),
      model,
    );
    expect(e.reasoning.some((i) => i.id === "balance")).toBe(true);
  });
  it("uses the one half it has, and says so", () => {
    const e = estimateFromFeatures(feat({ hp: 160, ac: 12 }), model);
    expect(e.offensiveCr).toBeUndefined();
    expect(e.cr).toBe(4);
    expect(e.assumptions.join(" ")).toMatch(/defenses alone/);
  });
  it("gives no CR and no estimate with neither half", () => {
    const e = estimateFromFeatures(feat({ assumptions: ["No name."] }), model);
    expect(e.cr).toBeUndefined();
    expect(e.estimate).toBeUndefined();
    expect(e.assumptions.at(-1)).toMatch(/no CR was estimated/);
  });
});

describe("flagging", () => {
  it("opens the engine reasoning with Estimated, not published", () => {
    const e = estimateFromFeatures(
      feat({ hp: 160, ac: 12, dpr: 80, attackDpr: 80, toHit: 4 }),
      model,
    );
    expect(e.estimate?.cr).toBe(4);
    expect(e.estimate?.reasoning[0]).toMatch(/^Estimated, not published: CR 4/);
    expect(e.estimate?.reasoning.length).toBeGreaterThan(3);
  });
});

describe("lair", () => {
  it("is a separate figure and leaves the main CR alone", () => {
    const f = feat({
      hp: 160,
      ac: 12,
      dpr: 80,
      attackDpr: 80,
      toHit: 4,
      lairDpr: 80,
    });
    const e = estimateFromFeatures(f, model);
    expect(e.cr).toBe(4);
    // Lair: 160 a round is CR 5; defense stays 4; mean 4.5 snaps to 5 or 4.
    expect(e.offensiveCr).toBeCloseTo(4, 6);
    expect(e.lairCr).toBeGreaterThanOrEqual(4);
  });
  it("is absent with no lair or legendary extras", () => {
    expect(
      estimateFromFeatures(feat({ hp: 160, ac: 12, dpr: 80, attackDpr: 80, toHit: 4 }), model)
        .lairCr,
    ).toBeUndefined();
  });
});
