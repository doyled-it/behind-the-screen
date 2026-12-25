import { describe, expect, it } from "vitest";
import { diffLines } from "../../src/core/intake/diff";

describe("diffLines", () => {
  it("marks same, added and deleted lines in order", () => {
    expect(diffLines("a\nb\nc", "a\nB\nc\nd")).toEqual([
      { kind: "same", text: "a" },
      { kind: "del", text: "b" },
      { kind: "add", text: "B" },
      { kind: "same", text: "c" },
      { kind: "add", text: "d" },
    ]);
  });

  it("is all same for equal text and empty for two empty strings", () => {
    expect(diffLines("a\nb", "a\nb").every((l) => l.kind === "same")).toBe(true);
    expect(diffLines("", "")).toEqual([]);
  });

  it("treats an empty before as all additions", () => {
    expect(diffLines("", "a\nb")).toEqual([
      { kind: "add", text: "a" },
      { kind: "add", text: "b" },
    ]);
  });

  it("stays fast and correct in shape for two large unlike texts", () => {
    const a = Array.from({ length: 5000 }, (_, i) => `a${i}`).join("\n");
    const b = Array.from({ length: 5000 }, (_, i) => `b${i}`).join("\n");
    const d = diffLines(a, b);
    expect(d.filter((l) => l.kind === "del")).toHaveLength(5000);
    expect(d.filter((l) => l.kind === "add")).toHaveLength(5000);
  });
});
