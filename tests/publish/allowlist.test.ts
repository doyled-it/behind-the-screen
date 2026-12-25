import { describe, expect, it } from "vitest";
import { FRONTMATTER_ALLOWLIST, pickFrontmatter } from "../../src/core/publish/allowlist";

describe("FRONTMATTER_ALLOWLIST", () => {
  it("matches the design spec, type by type", () => {
    expect(FRONTMATTER_ALLOWLIST).toEqual({
      campaign: [],
      session: ["bts-session", "bts-status", "bts-played", "fc-date", "fc-end", "fc-calendar"],
      pc: ["bts-class", "bts-ancestry", "bts-role", "bts-status", "level"],
      npc: ["bts-role"],
      location: ["bts-kind"],
      faction: [],
      thread: ["bts-kind", "bts-status"],
      loot: ["bts-rarity"],
      event: ["fc-date", "fc-end", "fc-calendar", "fc-display-name"],
      encounter: [],
      creature: [],
      table: [],
    });
  });

  it("never lists the keys that must appear nowhere", () => {
    const all = Object.values(FRONTMATTER_ALLOWLIST).flat();
    for (const key of ["bts-player", "bts-lines", "bts-veils", "bts-steps-done", "bts-publish"]) {
      expect(all).not.toContain(key);
    }
  });
});

describe("pickFrontmatter", () => {
  it("keeps only the allowed keys of the type, in allowlist order", () => {
    const out = pickFrontmatter("pc", {
      level: 3,
      "bts-class": "Rogue",
      hp: 31,
      ac: 16,
      "bts-player": "SECRET-name",
      aliases: ["SECRET-a"],
      "bts-role": "scout",
    });
    expect(Object.entries(out.values)).toEqual([
      ["bts-class", "Rogue"],
      ["bts-role", "scout"],
      ["level", 3],
    ]);
    expect(out.dropped).toEqual(["ac", "aliases", "bts-player", "hp"]);
  });

  it("drops a key that is allowed for another type", () => {
    expect(pickFrontmatter("npc", { "bts-class": "Rogue", "bts-role": "x" }).values).toEqual({
      "bts-role": "x",
    });
  });

  it("keeps nothing for a type with an empty list", () => {
    const out = pickFrontmatter("faction", { "bts-goal": "x", "bts-status": "active" });
    expect(out.values).toEqual({});
    expect(out.dropped).toEqual(["bts-goal", "bts-status"]);
  });

  it("keeps nothing for an unknown type", () => {
    const out = pickFrontmatter("handout", { "bts-role": "x" });
    expect(out.values).toEqual({});
    expect(out.dropped).toEqual(["bts-role"]);
  });

  it("drops a Date, a nested object, an array, a boolean and null", () => {
    const out = pickFrontmatter("event", {
      "fc-date": new Date("1204-06-03"),
      "fc-end": { nested: "x" },
      "fc-calendar": ["a"],
      "fc-display-name": true,
    });
    expect(out.values).toEqual({});
    expect(out.dropped).toEqual(["fc-calendar", "fc-date", "fc-display-name", "fc-end"]);
    expect(pickFrontmatter("npc", { "bts-role": null }).values).toEqual({});
  });

  it("drops a string of 201 characters and keeps one of 200", () => {
    expect(pickFrontmatter("npc", { "bts-role": "x".repeat(201) }).values).toEqual({});
    expect(pickFrontmatter("npc", { "bts-role": "x".repeat(200) }).values["bts-role"]).toHaveLength(
      200,
    );
  });

  it("drops an empty string and a string with control characters", () => {
    expect(pickFrontmatter("npc", { "bts-role": "" }).values).toEqual({});
    expect(pickFrontmatter("npc", { "bts-role": "   " }).values).toEqual({});
    expect(pickFrontmatter("npc", { "bts-role": "a\nb" }).values).toEqual({});
    expect(pickFrontmatter("npc", { "bts-role": "a\u0000b" }).values).toEqual({});
  });

  it("drops a number that is not finite", () => {
    expect(pickFrontmatter("session", { "bts-session": Infinity }).values).toEqual({});
    expect(pickFrontmatter("session", { "bts-session": NaN }).values).toEqual({});
    expect(pickFrontmatter("session", { "bts-session": 4 }).values).toEqual({ "bts-session": 4 });
  });

  it("drops a link value", () => {
    // A wikilink value is plain text to this function; the exporter's self-check removes it.
    // An unquoted wikilink parses as nested arrays, which this function drops.
    expect(pickFrontmatter("npc", { "bts-role": [["SECRET-x"]] }).values).toEqual({});
  });

  it("is not fooled by prototype keys", () => {
    const fm = JSON.parse('{"__proto__": {"bts-role": "x"}, "constructor": 1}') as Record<
      string,
      unknown
    >;
    expect(pickFrontmatter("npc", fm).values).toEqual({});
  });
});
