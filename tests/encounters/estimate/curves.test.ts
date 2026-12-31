import { describe, expect, it } from "vitest";
import {
  CR_LADDER,
  hit,
  invert,
  snapToLadder,
  valueAt,
} from "../../../src/core/encounters/estimate/curves";

// A small made-up table, one value per ladder step, to test the maths on its own.
const hp = CR_LADDER.map((cr) => 10 * 2 ** cr); // doubles with each CR

describe("CR_LADDER", () => {
  it("is 0, 1/8, 1/4, 1/2 and 1 to 30", () => {
    expect(CR_LADDER.length).toBe(34);
    expect(CR_LADDER.slice(0, 5)).toEqual([0, 0.125, 0.25, 0.5, 1]);
    expect(CR_LADDER[33]).toBe(30);
  });
});

describe("valueAt and invert", () => {
  it("round-trip on every ladder step, in log space and linear", () => {
    for (const cr of CR_LADDER) {
      expect(invert(hp, valueAt(hp, cr, true), true)).toBeCloseTo(cr, 6);
      expect(invert(hp, valueAt(hp, cr), false)).toBeCloseTo(cr, 6);
    }
  });

  it("interpolates between steps", () => {
    // Between CR 3 (80) and CR 4 (160): log midpoint is 80 * sqrt(2).
    expect(valueAt(hp, 3.5, true)).toBeCloseTo(80 * Math.SQRT2, 6);
    // Linear midpoint between CR 3 and 4.
    expect(valueAt(hp, 3.5)).toBeCloseTo(120, 6);
    expect(invert(hp, 120, false)).toBeCloseTo(3.5, 6);
  });

  it("clamps to the ends of the ladder", () => {
    expect(invert(hp, 1, true)).toBe(0);
    expect(invert(hp, 1e12, true)).toBe(30);
    expect(valueAt(hp, -3)).toBe(hp[0]);
    expect(valueAt(hp, 99)).toBe(hp[33]);
  });

  it("does not throw on non-finite values", () => {
    expect(invert(hp, Number.NaN, true)).toBe(0);
    expect(invert(hp, -5, true)).toBe(0);
  });
});

describe("hit", () => {
  it("is (21 + bonus - ac) / 20, kept between 5% and 95%", () => {
    expect(hit(10, 15)).toBeCloseTo(0.8, 10);
    expect(hit(5, 15)).toBeCloseTo(0.55, 10);
    expect(hit(-5, 30)).toBe(0.05);
    expect(hit(30, 10)).toBe(0.95);
  });
});

describe("snapToLadder", () => {
  it("picks the nearest CR on the ladder", () => {
    expect(snapToLadder(0.3)).toBe(0.25);
    expect(snapToLadder(0.1)).toBe(0.125);
    expect(snapToLadder(0.06)).toBe(0);
    expect(snapToLadder(0.4)).toBe(0.5);
    expect(snapToLadder(2.4)).toBe(2);
    expect(snapToLadder(2.6)).toBe(3);
    expect(snapToLadder(2.5)).toBe(3); // a tie goes up
    expect(snapToLadder(0.1875)).toBe(0.25);
    expect(snapToLadder(40)).toBe(30);
    expect(snapToLadder(-1)).toBe(0);
    expect(snapToLadder(Number.NaN)).toBe(0);
  });
});
