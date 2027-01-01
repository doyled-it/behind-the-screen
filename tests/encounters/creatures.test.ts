import { describe, expect, it } from "vitest";
import { buildNoteIndex } from "../../src/core/note-index";
import {
  creatureFromEntry,
  findCreature,
  resolveCreatures,
} from "../../src/core/encounters/creatures";
import { InMemoryVault } from "../helpers/in-memory-vault";

const note = (fm: string) => `---\n${fm}---\n# N\n`;

async function index(files: Record<string, string>) {
  return buildNoteIndex(new InMemoryVault(files));
}

const hound = note("bts-type: creature\nstatblock: true\nname: Marsh Hound\ncr: 0.25\n");

describe("creatureFromEntry", () => {
  it("accepts statblock true, 'true', 'inline' and bts-type creature", async () => {
    const idx = await index({
      "a.md": note("statblock: true\nname: A\ncr: 1\nxp: 300\n"),
      "b.md": note('statblock: "true"\nname: B\n'),
      "c.md": note("statblock: inline\nname: C\n"),
      "d.md": note("bts-type: creature\nname: D\n"),
    });
    expect(idx.map((e) => creatureFromEntry(e)?.name)).toEqual(["A", "B", "C", "D"]);
    expect(creatureFromEntry(idx[0]!)).toEqual({ name: "A", cr: 1, xp: 300, path: "a.md" });
    expect(creatureFromEntry(idx[3]!)).toEqual({ name: "D", path: "d.md" });
  });

  it("takes an NPC with a statblock and ignores one without", async () => {
    const idx = await index({
      "Bram.md": note("bts-type: npc\nstatblock: true\ncr: 2\n"),
      "Plain.md": note("bts-type: npc\n"),
    });
    expect(creatureFromEntry(idx[0]!)).toEqual({ name: "Bram", cr: 2, path: "Bram.md" });
    expect(creatureFromEntry(idx[1]!)).toBeUndefined();
  });
});

describe("findCreature", () => {
  it("resolves plain text, wikilinks with alias, path and heading, and paths", async () => {
    const idx = await index({ "shared/creatures/Marsh Hound.md": hound });
    for (const ref of [
      "Marsh Hound",
      "marsh hound",
      "[[Marsh Hound]]",
      "[[Marsh Hound|hound]]",
      "[[shared/creatures/Marsh Hound]]",
      "[[Marsh Hound#Traits]]",
      "[[creatures/Marsh Hound.md|x]]",
      "shared/creatures/Marsh Hound.md",
      "shared/creatures/Marsh Hound",
    ]) {
      expect(findCreature(idx, ref)?.path, ref).toBe("shared/creatures/Marsh Hound.md");
    }
  });

  it("returns undefined for no match and for ambiguity, but the path form resolves", async () => {
    const idx = await index({
      "a/Wolf.md": note("statblock: true\nname: Wolf\n"),
      "b/Wolf.md": note("statblock: true\nname: Wolf\n"),
    });
    expect(findCreature(idx, "Wolf")).toBeUndefined();
    expect(findCreature(idx, "Dragon")).toBeUndefined();
    expect(findCreature(idx, "[[a/Wolf]]")?.path).toBe("a/Wolf.md");
  });

  it("ignores notes that are not creatures", async () => {
    const idx = await index({ "Bob.md": note("bts-type: npc\n") });
    expect(findCreature(idx, "Bob")).toBeUndefined();
  });
});

describe("resolveCreatures", () => {
  it("sets counts and warns on unresolved lines", async () => {
    const idx = await index({
      "a/Wolf.md": note("statblock: true\nname: Wolf\n"),
      "b/Wolf.md": note("statblock: true\nname: Wolf\n"),
      "Marsh Hound.md": hound,
    });
    const { creatures, warnings } = resolveCreatures(idx, [
      { reference: "[[Marsh Hound|hound]]", count: 2 },
      { reference: "[[Wolf]]" },
      { reference: "Ghost", count: 3 },
    ]);
    expect(creatures).toEqual([
      { name: "Marsh Hound", cr: 0.25, path: "Marsh Hound.md", count: 2 },
      { name: "Wolf" },
      { name: "Ghost", count: 3 },
    ]);
    expect(warnings.map((w) => [w.code, w.subject])).toEqual([
      ["unresolved-creature", "Wolf"],
      ["unresolved-creature", "Ghost"],
    ]);
    expect(warnings[0]?.message).toMatch(/not found or matched more than one/);
  });
});
