import { describe, expect, it } from "vitest";
import { normalizeLevel } from "../../src/core/encounters/levels";

describe("normalizeLevel", () => {
  it("reads whole levels from numbers and numeric strings", () => {
    expect(normalizeLevel(3)).toEqual({ level: 3 });
    expect(normalizeLevel("3")).toEqual({ level: 3 });
    expect(normalizeLevel(" 20 ")).toEqual({ level: 20 });
  });

  it("rounds a fractional level down and says so", () => {
    expect(normalizeLevel(3.5)).toEqual({ level: 3, adjusted: "rounded" });
    expect(normalizeLevel("4.9")).toEqual({ level: 4, adjusted: "rounded" });
  });

  it("caps a level above 20 and says so", () => {
    expect(normalizeLevel(25)).toEqual({ level: 20, adjusted: "capped" });
  });

  it.each([0, 0.9, -1, "x", "", null, undefined, NaN, Infinity, true, {}])(
    "rejects %j",
    (input) => {
      expect(normalizeLevel(input)).toBeUndefined();
    },
  );
});
