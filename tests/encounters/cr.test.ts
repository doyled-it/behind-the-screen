import { describe, expect, it } from "vitest";
import { formatCr, parseCr, xpForCr } from "../../src/core/encounters/cr";

describe("parseCr", () => {
  it.each([
    ["1/8", 0.125],
    [0.125, 0.125],
    [".25", 0.25],
    ["0.25", 0.25],
    ["1/4", 0.25],
    ["1/2", 0.5],
    [0.5, 0.5],
    ["CR 2", 2],
    ["cr 1/4", 0.25],
    [" 2 ", 2],
    ["2 (450 XP)", 2],
    ["0", 0],
    [0, 0],
    [30, 30],
    ["17", 17],
  ])("reads %j as %j", (input, expected) => {
    expect(parseCr(input)).toBe(expected);
  });

  it.each([0.3, -1, 31, 1.5, NaN, Infinity, "abc", "", "1/3", undefined, null, true, {}, [2]])(
    "does not read %j",
    (input) => {
      expect(parseCr(input)).toBeUndefined();
    },
  );
});

describe("formatCr and xpForCr", () => {
  it("writes fractions the way a stat block does", () => {
    expect(formatCr(0.125)).toBe("1/8");
    expect(formatCr(0.25)).toBe("1/4");
    expect(formatCr(0.5)).toBe("1/2");
    expect(formatCr(0)).toBe("0");
    expect(formatCr(17)).toBe("17");
  });

  it("gives the SRD XP for a CR and nothing for others", () => {
    expect(xpForCr(0)).toBe(0);
    expect(xpForCr(0.125)).toBe(25);
    expect(xpForCr(17)).toBe(18000);
    expect(xpForCr(0.3)).toBeUndefined();
  });
});
