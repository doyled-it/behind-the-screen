import { describe, expect, it } from "vitest";
import {
  asIsoDate,
  asList,
  asNumber,
  asText,
  asWikilink,
  basename,
  dirname,
  isRecord,
  readSecrets,
  readTextList,
  slugify,
  textId,
} from "../../../src/core/import/strong-start/coerce";

describe("isRecord", () => {
  it("accepts plain objects only", () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord("x")).toBe(false);
  });
});

describe("asText", () => {
  it("returns trimmed non-empty strings and finite numbers as text", () => {
    expect(asText("  hi ")).toBe("hi");
    expect(asText(7)).toBe("7");
    expect(asText("   ")).toBeUndefined();
    expect(asText(Number.NaN)).toBeUndefined();
    expect(asText(Infinity)).toBeUndefined();
    expect(asText(null)).toBeUndefined();
    expect(asText({})).toBeUndefined();
  });
});

describe("asNumber", () => {
  it("reads finite numbers and numeric strings", () => {
    expect(asNumber(4)).toBe(4);
    expect(asNumber("4")).toBe(4);
    expect(asNumber(" 7 ")).toBe(7);
    expect(asNumber("abc")).toBeUndefined();
    expect(asNumber("")).toBeUndefined();
    expect(asNumber(Number.NaN)).toBeUndefined();
    expect(asNumber(undefined)).toBeUndefined();
  });
});

describe("asList", () => {
  it("wraps scalars and maps null to empty", () => {
    expect(asList([1, 2])).toEqual([1, 2]);
    expect(asList(undefined)).toEqual([]);
    expect(asList(null)).toEqual([]);
    expect(asList("a")).toEqual(["a"]);
  });
});

describe("readTextList", () => {
  it("reads items by the Strong Start rules", () => {
    expect(
      readTextList([
        " a ",
        3,
        { Violence: "off-screen only" },
        [["Ann"]],
        ["spiders", "snakes"],
        "",
        "  ",
      ]),
    ).toEqual(["a", "3", "Violence: off-screen only", "[[Ann]]", "[spiders, snakes]"]);
  });
  it("treats a scalar as a list of one", () => {
    expect(readTextList("spiders")).toEqual(["spiders"]);
    expect(readTextList(null)).toEqual([]);
  });
});

describe("asIsoDate", () => {
  it("reads Dates and real calendar strings", () => {
    expect(asIsoDate(new Date("2026-07-18T00:00:00Z"))).toBe("2026-07-18");
    expect(asIsoDate(" 2026-07-18 ")).toBe("2026-07-18");
    expect(asIsoDate("2026-02-31")).toBeUndefined();
    expect(asIsoDate("July 18")).toBeUndefined();
    expect(asIsoDate(new Date("nope"))).toBeUndefined();
    expect(asIsoDate(5)).toBeUndefined();
  });
});

describe("asWikilink", () => {
  it("accepts links and the nested array YAML makes of an unquoted link", () => {
    expect(asWikilink("[[Mill]]")).toBe("[[Mill]]");
    expect(asWikilink("  [[Mill|the mill]] ")).toBe("[[Mill|the mill]]");
    expect(asWikilink([["Mill"]])).toBe("[[Mill]]");
    expect(asWikilink("Mill")).toBeUndefined();
    expect(asWikilink("[[]]")).toBeUndefined();
    expect(asWikilink(undefined)).toBeUndefined();
  });
});

describe("textId", () => {
  it("is stable and prefixed", () => {
    expect(textId("s", "x")).toBe(textId("s", "x"));
    expect(textId("s", "x").startsWith("s-")).toBe(true);
    expect(textId("s", "x")).not.toBe(textId("s", "y"));
    expect(textId("s", "x")).toMatch(/^s-[0-9a-z]+$/);
  });
});

describe("slugify, basename, dirname", () => {
  it("slugifies", () => {
    expect(slugify("  The Mill: Part 2! ")).toBe("the-mill-part-2");
  });
  it("splits paths", () => {
    expect(basename("a/b/Session 1.md")).toBe("Session 1");
    expect(basename("Note.md")).toBe("Note");
    expect(dirname("a/b/Session 1.md")).toBe("a/b");
    expect(dirname("Note.md")).toBe("");
  });
});

describe("readSecrets", () => {
  it("reads strings and records, dedupes by id and drops junk", () => {
    const secrets = readSecrets([
      "Plain secret",
      { id: "s-1a", text: "A", revealed: true, note: "n" },
      { text: "A" },
      { text: "A" },
      7,
    ]);
    expect(secrets).toHaveLength(3);
    expect(secrets[0]).toEqual({
      id: textId("s", "Plain secret"),
      text: "Plain secret",
      revealed: false,
      archived: false,
    });
    expect(secrets[1]).toEqual({
      id: "s-1a",
      text: "A",
      revealed: true,
      archived: false,
      note: "n",
    });
    expect(secrets[2]?.id).toBe(textId("s", "A"));
  });
  it("keeps a record with an id and no text", () => {
    expect(readSecrets({ id: "s-x" })).toEqual([
      { id: "s-x", text: "", revealed: false, archived: false },
    ]);
  });
  it("replaces an invalid id and drops an item with no id and no text", () => {
    expect(readSecrets([{ id: "bad id!", text: "T" }, { id: "bad id!" }])).toEqual([
      { id: textId("s", "T"), text: "T", revealed: false, archived: false },
    ]);
  });
  it("sets flags only for true", () => {
    const [s] = readSecrets([{ id: "s-1", text: "T", revealed: "true", archived: true }]);
    expect(s?.revealed).toBe(false);
    expect(s?.archived).toBe(true);
  });
});
