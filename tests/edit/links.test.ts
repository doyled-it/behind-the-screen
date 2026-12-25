import { describe, expect, it } from "vitest";
import { linkFor, linkName, quoteLink } from "../../src/core/edit/links";

describe("linkFor", () => {
  const paths = [
    "campaigns/a/sessions/Session 1.md",
    "campaigns/b/sessions/Session 1.md",
    "campaigns/a/npcs/Maro Pell.md",
  ];
  it("uses the bare name when unique", () => {
    expect(linkFor("campaigns/a/npcs/Maro Pell.md", paths)).toBe("[[Maro Pell]]");
  });
  it("uses the path form when the name is duplicated", () => {
    expect(linkFor("campaigns/a/sessions/Session 1.md", paths)).toBe(
      "[[campaigns/a/sessions/Session 1]]",
    );
  });
});

describe("quoteLink", () => {
  it("wraps in double quotes", () => {
    expect(quoteLink("[[Name]]")).toBe('"[[Name]]"');
  });
});

describe("linkName", () => {
  it("reads a quoted link", () => {
    expect(linkName("[[A]]")).toBe("A");
  });
  it("drops alias and heading", () => {
    expect(linkName("[[A|b]]")).toBe("A");
    expect(linkName("[[A#h]]")).toBe("A");
  });
  it("reads the nested array form", () => {
    expect(linkName([["A"]])).toBe("A");
  });
  it("returns null for non-links", () => {
    expect(linkName(5)).toBeNull();
    expect(linkName("plain")).toBeNull();
    expect(linkName(undefined)).toBeNull();
  });
});
