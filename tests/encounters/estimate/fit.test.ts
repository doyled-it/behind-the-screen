import { describe, expect, it } from "vitest";
import { CR_LADDER } from "../../../src/core/encounters/estimate/curves";
import { fitTables, type FitRow } from "../../../src/core/encounters/estimate/fit";

const row = (cr: number, hp: number, extra: Partial<FitRow> = {}): FitRow => ({
  cr,
  hp,
  ac: 12,
  toHit: 4,
  dc: 12,
  dpr: 10,
  ...extra,
});

describe("fitTables", () => {
  it("takes the median per CR", () => {
    const t = fitTables([row(1, 10), row(1, 20), row(1, 90), row(2, 200)]);
    const at = (cr: number) => CR_LADDER.indexOf(cr);
    expect(t.hp[at(1)]).toBeCloseTo(20, 6);
    expect(t.hp[at(2)]).toBeCloseTo(200, 6);
  });

  it("averages the two middle values for an even count", () => {
    const t = fitTables([row(1, 10), row(1, 20), row(2, 100)]);
    expect(t.hp[CR_LADDER.indexOf(1)]).toBeCloseTo(15, 6);
  });

  it("pools a CR that falls below the one before it, weighted by count", () => {
    // CR 1 median 100 (3 rows), CR 2 median 40 (1 row): pooled to (100 * 3 + 40) / 4 = 85.
    const t = fitTables([row(1, 100), row(1, 100), row(1, 100), row(2, 40)]);
    expect(t.hp[CR_LADDER.indexOf(1)]).toBeGreaterThanOrEqual(85 - 1e-9);
    expect(t.hp[CR_LADDER.indexOf(2)]).toBeGreaterThanOrEqual(t.hp[CR_LADDER.indexOf(1)] ?? 0);
  });

  it("interpolates CRs with no creature, in log space for hp and dpr", () => {
    const t = fitTables([
      row(0, 4, { dpr: 2 }),
      row(4, 64, { dpr: 32 }),
      row(30, 700, { dpr: 300 }),
    ]);
    // CR 2 sits halfway between 0 and 4 on the ladder, so log midpoint of 4 and 64 is 16.
    expect(t.hp[CR_LADDER.indexOf(2)]).toBeCloseTo(16, 6);
    expect(t.dpr[CR_LADDER.indexOf(2)]).toBeCloseTo(8, 6);
    // Linear for AC and bonuses: constant here.
    expect(t.ac[CR_LADDER.indexOf(2)]).toBeCloseTo(12, 6);
  });

  it("never decreases, and the empty fit still rises", () => {
    const t = fitTables([row(0, 50), row(1, 20), row(2, 5), row(30, 5)]);
    for (const key of ["hp", "ac", "toHit", "dc", "dpr"] as const)
      for (let i = 1; i < t[key].length; i++)
        expect(t[key][i] ?? 0).toBeGreaterThanOrEqual(t[key][i - 1] ?? 0);
    const empty = fitTables([]);
    for (let i = 1; i < empty.hp.length; i++)
      expect(empty.hp[i] ?? 0).toBeGreaterThan(empty.hp[i - 1] ?? 0);
  });

  it("ignores missing and non-positive values for a feature", () => {
    const t = fitTables([
      row(1, 20, { dpr: 0 }),
      row(1, 20, { dpr: 10 }),
      row(1, 20, { dc: undefined }),
      row(2, 40, { dpr: 30 }),
      row(0, 2),
      row(30, 600, { dpr: 500 }),
    ]);
    expect(t.dpr[CR_LADDER.indexOf(1)]).toBeCloseTo(10, 6);
  });

  it("does not throw on no rows", () => {
    const t = fitTables([]);
    expect(t.hp.length).toBe(34);
    expect(t.hp.every((v) => Number.isFinite(v))).toBe(true);
  });
});
