import { describe, expect, it } from "vitest";
import { MAX_DRAFT, cleanDraft, isPlayerVisible, shapeOf } from "../../src/core/ai/clean";
import type { DraftKind } from "../../src/core/post-session/draft-provider";

const hostile =
  "![[Secret]] ![x](https://evil.example/p.png) <img src=x> <% tp.file.delete() %> `= dv.pages()`\n```dataviewjs\napp.vault\n```\n> [!bts-gm] hi\n# Head\n%%hidden%% [click](javascript:alert(1)) https://evil.example/?q=1\n[r]: https://evil.example";

const KINDS: DraftKind[] = [
  "log",
  "recap",
  "npc-update",
  "thread-update",
  "next-seeds",
  "strong-start",
  "scene-ideas",
  "secret-ideas",
];

function expectInert(text: string) {
  expect(text).not.toContain("![");
  expect(text).not.toContain("<");
  expect(text).not.toContain("`");
  expect(text).not.toContain("%%");
  expect(text).not.toContain("](");
  expect(text).not.toContain("://");
  expect(text.toLowerCase()).not.toContain("javascript:");
  for (const line of text.split("\n")) {
    expect(line).not.toMatch(/^\s*#{1,6}(\s|$)/);
    expect(line).not.toMatch(/^\s*>/);
  }
}

describe("shape and visibility", () => {
  it("maps kinds to shapes", () => {
    expect(shapeOf("npc-update")).toBe("one-line");
    expect(shapeOf("thread-update")).toBe("one-line");
    expect(shapeOf("next-seeds")).toBe("lines");
    expect(shapeOf("scene-ideas")).toBe("lines");
    expect(shapeOf("secret-ideas")).toBe("lines");
    expect(shapeOf("log")).toBe("prose");
    expect(shapeOf("recap")).toBe("prose");
    expect(shapeOf("strong-start")).toBe("prose");
  });
  it("marks only the recap as player-visible", () => {
    expect(KINDS.filter(isPlayerVisible)).toEqual(["recap"]);
  });
});

describe("cleanDraft", () => {
  it.each(KINDS)("neutralises hostile output for %s", (kind) => {
    const c = cleanDraft(hostile, kind);
    expectInert(c.text);
    expect(c.removed.length).toBeGreaterThan(0);
  });

  it("names what it took out", () => {
    const c = cleanDraft(hostile, "log");
    expect(c.removed).toEqual(
      expect.arrayContaining([
        "code formatting",
        "HTML or template tags",
        "links",
        "embeds",
        "headings or dividers",
      ]),
    );
    expect(cleanDraft("Plain text.", "log").removed).toEqual([]);
  });

  it.each([
    "!![[a]]",
    "!\u200b[[a]]",
    "!`[[a]]",
    "!%%[[a]]",
    "!\u202e[[a]]",
    "!\u0000[[a]]",
    "!\u00ad[[a]]",
    "!\u2060[[a]]",
    "!~~~[[a]]",
    "!<>[[a]]",
    "!<b>[[a]]",
    "!%%x%%[[a]]",
    "!\n[[a]]\n![[b]]",
    "!(https://e.example)[[a]]",
    "!![x](u)[[a]]",
    "![x](u)",
    "![x][r]\n[r]: http://e.example",
  ])("cannot rebuild an embed from what it strips: %j", (raw) => {
    for (const kind of KINDS) {
      const t = cleanDraft(raw, kind).text;
      expect(t).not.toContain("![");
    }
  });

  it("cannot rebuild a link, tag or comment by splitting it", () => {
    for (const raw of [
      "[a]\u200b(http://e.example)",
      "[a](h\u200bttp://e.example)",
      "[a]%%%%(http://e.example)",
      "[a]`(`http://e.example)",
      "%%%%hidden%%%%",
      "%\u200b%hidden",
      "%`%hidden",
      "java\u200bscript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "vbscript:x",
      "File:foo",
      "mailto:a@b.example",
      "obsidian://open?vault=x",
      "data:text/html;base64,AAAA",
      "h\u200bttps://e.example",
      "<<script>>",
    ]) {
      const t = cleanDraft(raw, "log").text;
      expect(t).not.toContain("%%");
      expect(t).not.toContain("](");
      expect(t).not.toContain("://");
      expect(t).not.toContain("<");
      expect(t.toLowerCase()).not.toMatch(/\b(javascript|vbscript|file|mailto|obsidian|data):\S/);
    }
  });

  it("strips blockquote, heading and callout markers, even nested or after list markers", () => {
    for (const raw of [
      "> [!bts-gm] x",
      ">> > [!bts-gm] x",
      "  > [!bts-gm] x",
      "# H\n## H2\n###### H6",
      "#\n##",
      "- > [!bts-gm] x",
      "1. # H",
      "> # > # H",
      "\t> x",
      "#\tTabbed",
    ]) {
      for (const kind of ["log", "recap", "next-seeds"] as DraftKind[]) {
        expectInert(cleanDraft(raw, kind).text);
      }
    }
  });

  it("keeps hashtags and does not touch seven hashes", () => {
    expect(cleanDraft("#thread and #npc", "log").text).toBe("#thread and #npc");
    expect(cleanDraft("####### seven", "log").text).toBe("####### seven");
  });

  it("drops rule and setext lines", () => {
    expect(cleanDraft("Title\n===\nbody\n---\n* * *\n_ _ _\nend", "log").text).toBe(
      "Title\nbody\nend",
    );
    expect(cleanDraft("---\nkey: x\n---\nbody", "log").text).toBe("key: x\nbody");
  });

  it("keeps wikilinks, tags and arrows", () => {
    const s = "[[Vera]] #thread A -> B and [[Vera|the spy]]";
    const c = cleanDraft(s, "log");
    expect(c.text).toBe(s);
    expect(c.removed).toEqual([]);
  });

  it("keeps ordinary words that contain a scheme name", () => {
    const s = "Her profile: tall. Metadata: none. A file: cabinet.";
    expect(cleanDraft(s, "log").text).toBe(s);
  });

  it("turns links into their text", () => {
    expect(cleanDraft("see [the map](https://e.example/m) now", "log").text).toBe(
      "see the map now",
    );
    expect(cleanDraft("a ](b) c", "log").text).toBe("a ] (b) c");
    expect(cleanDraft("go to https://e.example/x now", "log").text).toBe(
      "go to (link removed) now",
    );
  });

  it("removes control, zero-width and bidi characters and normalises CRLF", () => {
    const c = cleanDraft("a\u0000b\u202ec\u200bd\u2066e\ufefff\r\ng\rh\u2028i", "log");
    expect(c.text).toBe("abcdef\ng\nh\ni");
    expect(c.removed).toContain("hidden characters");
  });

  it("leaves one line for an npc update", () => {
    expect(cleanDraft("- Vera is now\n\n- hostile.\n# x", "npc-update").text).toBe(
      "Vera is now hostile. x",
    );
    expect(cleanDraft("Line one\nLine two", "thread-update").text).not.toContain("\n");
  });

  it("leaves one item per line for seeds, without markers", () => {
    const raw =
      "- one\n* two\n+ three\n1. four\n2) five\n- [ ] six\n- [x] seven\n\n  - eight\n- - nine";
    expect(cleanDraft(raw, "next-seeds").text).toBe(
      "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine",
    );
    expect(cleanDraft("- a\n- b", "scene-ideas").text).toBe("a\nb");
    expect(cleanDraft("- a\n- b", "secret-ideas").text).toBe("a\nb");
  });

  it("keeps list markers in prose", () => {
    expect(cleanDraft("- a\n- b", "log").text).toBe("- a\n- b");
  });

  it("caps the length and says so", () => {
    const c = cleanDraft("a".repeat(MAX_DRAFT + 500), "log");
    expect(c.text.length).toBe(MAX_DRAFT);
    expect(c.removed).toContain("text over the limit");
    expect(cleanDraft("a".repeat(MAX_DRAFT), "log").removed).toEqual([]);
  });

  it("does not cut a surrogate pair in half", () => {
    const c = cleanDraft("a".repeat(MAX_DRAFT - 1) + "\u{1F600}", "log");
    expect(c.text.length).toBeLessThanOrEqual(MAX_DRAFT);
    expect(c.text).not.toMatch(/[\ud800-\udbff]$/);
  });

  it("is idempotent", () => {
    for (const kind of KINDS) {
      const once = cleanDraft(hostile, kind).text;
      expect(cleanDraft(once, kind).text).toBe(once);
    }
  });

  it("handles empty output", () => {
    expect(cleanDraft("", "log")).toEqual({ text: "", removed: [] });
    expect(cleanDraft("  \n ", "log").text).toBe("");
  });

  it("finishes quickly on adversarial input", () => {
    const start = Date.now();
    cleanDraft("[".repeat(20000) + "](" + "!".repeat(20000), "log");
    cleanDraft("> ".repeat(10000) + "x", "log");
    cleanDraft("[a](".repeat(5000), "log");
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

describe("cleanDraft on a huge reply", () => {
  it.each([
    ["letters", "a"],
    ["opening brackets", "["],
    ["dotted words", "a."],
  ])("stays quick on a long run of %s", (_name, unit) => {
    const started = performance.now();
    const out = cleanDraft(unit.repeat(2_000_000 / unit.length), "log");
    expect(performance.now() - started).toBeLessThan(3000);
    expect(out.text.length).toBeLessThanOrEqual(MAX_DRAFT);
    expect(out.removed).toContain("text over the limit");
  });
});

describe("round 1 security fixes", () => {
  // I1
  it.each(["\u00a0", "\u2003", "\u3000", "\u202f"])(
    "does not let a Unicode space (%j) hide a callout start",
    (sp) => {
      const c = cleanDraft(`${sp}> [!bts-gm]- GM notes\nThe party won the ford.`, "recap");
      for (const line of c.text.split("\n")) expect(line.trimStart()).not.toMatch(/^>/);
    },
  );
  it("does not let a Unicode space hide a heading", () => {
    const c = cleanDraft("\u00a0## Secrets and clues\nText", "recap");
    expect(c.text).not.toMatch(/^\s*#/m);
  });

  // I2
  it.each([
    "\u{e0073}\u{e0065}",
    "\u061c",
    "\u034f",
    "\u115f",
    "\u3164",
    "\u2065",
    "\ufff9",
    "\u200d",
    "\u202e",
  ])("strips the invisible character %j from replies and reports it", (ch) => {
    const c = cleanDraft(`Hi${ch}there`, "log");
    expect(c.text).toBe("Hithere");
    expect(c.removed).toContain("hidden characters");
  });
  it("keeps newline, tab and a single variation selector, strips a second", () => {
    expect(cleanDraft("a\tb\nc", "log").text).toBe("a\tb\nc");
    expect(cleanDraft("\u2764\ufe0f y", "log").text).toBe("\u2764\ufe0f y");
    expect(cleanDraft("\u2764\ufe0f\ufe0f y", "log").text).toBe("\u2764\ufe0f y");
    expect(cleanDraft("\u2764\ufe0e\ufe0f y", "log").text).toBe("\u2764\ufe0e y");
  });

  it("strips blank-looking characters and noncharacters", () => {
    expect(cleanDraft("a\u2800b\ufffec", "log").text).toBe("abc");
  });

  it("keeps a variation selector only where it changes a symbol", () => {
    expect(cleanDraft("a\ufe0fx\ufe0e y", "log").text).toBe("ax y");
    expect(cleanDraft("\u2764\ufe0f 1\ufe0f\u20e3 #\ufe0f", "log").text).toBe(
      "\u2764\ufe0f 1\ufe0f\u20e3 #\ufe0f",
    );
  });

  it("reads a lone carriage return as a line break, not as nothing", () => {
    expect(cleanDraft("a\rb", "log").text).toBe("a\nb");
  });

  // M1
  it("returns empty text when the passes cannot settle", () => {
    let s = "%[%](u)";
    for (let i = 0; i < 40; i++) s = s.replace("](", "%[%](u)](");
    const c = cleanDraft(s, "log");
    if (c.text !== "") expect(c.text).not.toContain("%%");
    else expect(c.removed.length).toBeGreaterThan(0);
  });

  // M6
  it("removes link definitions inside list items and one-slash urls", () => {
    const c = cleanDraft("[click][b]\n- [b]: https:/evil.example/x\n//evil.example/x", "log");
    expect(c.text).not.toContain("evil.example");
  });
  // M7
  it("turns :: into :", () => {
    const c = cleanDraft("[bts-status:: dead]", "npc-update");
    expect(c.text).not.toContain("::");
  });
  // M8
  it("removes $$", () => {
    expect(cleanDraft("a\n$$\nb", "recap").text).not.toContain("$$");
  });
});
