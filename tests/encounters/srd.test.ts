import { describe, expect, it } from "vitest";
import {
  CR_ZERO_XP_DEFAULT,
  SRD_ATTRIBUTION,
  TRIVIAL_BELOW_RATIO,
  XP_BUDGET_PER_CHARACTER,
  XP_BY_CR,
  budgetForLevel,
} from "../../src/core/encounters/srd";

// Typed from the SRD 5.2.1 "XP Budget per Character" table (Gameplay Toolbox, Combat Encounters,
// document page 202). One row per level: [Low, Moderate, High].
const SRD_BUDGET: [number, number, number][] = [
  [50, 75, 100],
  [100, 150, 200],
  [150, 225, 400],
  [250, 375, 500],
  [500, 750, 1100],
  [600, 1000, 1400],
  [750, 1300, 1700],
  [1000, 1700, 2100],
  [1300, 2000, 2600],
  [1600, 2300, 3100],
  [1900, 2900, 4100],
  [2200, 3700, 4700],
  [2600, 4200, 5400],
  [2900, 4900, 6200],
  [3300, 5400, 7800],
  [3800, 6100, 9800],
  [4500, 7200, 11700],
  [5000, 8700, 14200],
  [5500, 10700, 17200],
  [6400, 13200, 22000],
];

// Typed from the SRD 5.2.1 "Experience Points by Challenge Rating" table (Monsters, page 256).
const SRD_XP: [number, number][] = [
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

describe("SRD 5.2.1 tables", () => {
  it("holds the XP budget per character, cell by cell", () => {
    expect(XP_BUDGET_PER_CHARACTER).toHaveLength(20);
    SRD_BUDGET.forEach(([low, moderate, high], i) => {
      expect(XP_BUDGET_PER_CHARACTER[i], `level ${i + 1}`).toEqual({ low, moderate, high });
    });
  });

  it("holds the XP by challenge rating, cell by cell", () => {
    const table = new Map(XP_BY_CR);
    expect(table.get(0)).toBe(0);
    for (const [cr, xp] of SRD_XP) expect(table.get(cr), `CR ${cr}`).toBe(xp);
    expect(XP_BY_CR).toHaveLength(SRD_XP.length + 1);
  });

  it("looks a budget up by level", () => {
    expect(budgetForLevel(3)).toEqual({ low: 150, moderate: 225, high: 400 });
    expect(budgetForLevel(20)).toEqual({ low: 6400, moderate: 13200, high: 22000 });
  });

  it("carries the attribution statement the SRD requires", () => {
    expect(SRD_ATTRIBUTION).toContain(
      "This work includes material from the System Reference Document 5.2.1",
    );
    expect(SRD_ATTRIBUTION).toContain("Wizards of the Coast LLC");
    expect(SRD_ATTRIBUTION).toContain("https://www.dndbeyond.com/srd");
    expect(SRD_ATTRIBUTION).toContain("https://creativecommons.org/licenses/by/4.0/legalcode");
  });

  it("names the two engine choices as constants", () => {
    expect(CR_ZERO_XP_DEFAULT).toBe(10);
    expect(TRIVIAL_BELOW_RATIO).toBe(0.5);
  });
});
