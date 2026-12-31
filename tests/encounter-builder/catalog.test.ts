import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findCampaigns } from "../../src/core/campaigns";
import { creatureCatalog, findInCatalog, hpRange } from "../../src/core/encounter-builder/catalog";
import {
  addMonster,
  clampCount,
  emptyState,
  partyPicks,
} from "../../src/core/encounter-builder/state";
import { parseNote } from "../../src/core/frontmatter";
import type { NoteEntry } from "../../src/core/note-index";

const campaignNote = (folder: string, id: string): NoteEntry => ({
  path: `${folder}/${id}.md`,
  frontmatter: { "bts-type": "campaign", "bts-id": id },
});
const creature = (path: string, fm: Record<string, unknown>): NoteEntry => ({
  path,
  frontmatter: { statblock: true, "bts-type": "creature", ...fm },
});

const index: NoteEntry[] = [
  campaignNote("a", "alpha"),
  campaignNote("b", "beta"),
  creature("a/creatures/Zed.md", { cr: 1, hp: 30, hit_dice: "4d8 + 8" }),
  creature("a/creatures/Bandit.md", { cr: "1/8", hp: "11 (2d8 + 2)" }),
  creature("b/creatures/Other Campaign Beast.md", { cr: 1 }),
  creature("shared/Marsh Hound.md", { cr: "1/4", xp: 75 }),
  { path: "a/pcs/Rae.md", frontmatter: { "bts-type": "pc", statblock: true, level: 3 } },
  { path: "a/notes/Not a creature.md", frontmatter: { "bts-type": "npc" } },
  creature("a/creatures/Homebrew.md", {
    ...(parseNote(
      readFileSync("fixtures/interop/fantasy-statblocks/valid/creature-full.md", "utf8"),
    ).frontmatter ?? {}),
    name: "Homebrew",
    cr: undefined,
    lair_actions: [{ name: "Tremor", desc: "The ground shakes." }, "Spores"],
  }),
];
const campaigns = findCampaigns(index);
const alpha = campaigns.find((c) => c.id === "alpha")!;

describe("hpRange", () => {
  it("reads NdM + K: 2d8 + 2 is 4 to 18", () => {
    // min = 2 + 2 = 4; max = 2 * 8 + 2 = 18
    expect(hpRange("2d8 + 2")).toEqual({ min: 4, max: 18 });
  });
  it("reads the dice in a text hp and keeps min at least 1", () => {
    // 3d6 - 10: min = 3 - 10 = -7, so 1; max = 18 - 10 = 8
    expect(hpRange("5 (3d6 - 10)")).toEqual({ min: 1, max: 8 });
  });
  it("is undefined with no dice", () => {
    expect(hpRange("lots")).toBeUndefined();
  });
});

describe("creatureCatalog", () => {
  const catalog = creatureCatalog(index, alpha, campaigns);
  const names = catalog.map((c) => c.name);

  it("excludes another campaign's creature, PCs and non-creatures, and sorts by name", () => {
    expect(names).toEqual(["Bandit", "Homebrew", "Marsh Hound", "Zed"]);
  });

  it("reads published cr, xp and hp", () => {
    expect(findInCatalog(catalog, "zed")).toMatchObject({
      cr: 1,
      statHp: 30,
      hpRange: { min: 12, max: 40 }, // 4d8 + 8: min 4 + 8, max 32 + 8
    });
    expect(findInCatalog(catalog, "Bandit")).toMatchObject({
      cr: 0.125,
      statHp: 11,
      hpRange: { min: 4, max: 18 },
    });
    expect(findInCatalog(catalog, "Marsh Hound")).toMatchObject({ cr: 0.25, xp: 75 });
    expect(findInCatalog(catalog, "Marsh Hound")?.estimate).toBeUndefined();
  });

  it("estimates only a note with neither cr nor xp, and lists lair actions", () => {
    const h = findInCatalog(catalog, "Homebrew");
    expect(h?.estimate?.cr).toBeDefined();
    expect(h?.lairActions).toEqual(["Tremor", "Spores"]);
    expect(findInCatalog(catalog, "Zed")?.estimate).toBeUndefined();
  });

  it("finds nothing for an unknown name", () => {
    expect(findInCatalog(catalog, "Nobody")).toBeUndefined();
  });
});

describe("state", () => {
  it("clamps a count to 1..99", () => {
    expect(clampCount(0)).toBe(1);
    expect(clampCount(-4)).toBe(1);
    expect(clampCount("")).toBe(1);
    expect(clampCount(undefined)).toBe(1);
    expect(clampCount(Number.NaN)).toBe(1);
    expect(clampCount(1e9)).toBe(99);
    expect(clampCount(Infinity)).toBe(99);
    expect(clampCount(3.9)).toBe(3);
    expect(clampCount("4")).toBe(4);
  });

  it("adds to the count of a same-named monster, ignoring case", () => {
    const s0 = emptyState([], null);
    expect(s0.aim).toBe("high");
    const s1 = addMonster(addMonster(s0, "Road Bandit", 2), "road bandit", 3);
    expect(s1.monsters).toEqual([{ name: "Road Bandit", count: 5 }]);
    expect(s0.monsters).toEqual([]);
    expect(addMonster(s1, "Road Bandit", 500).monsters[0]?.count).toBe(99);
    expect(addMonster(s1, "   ").monsters).toHaveLength(1);
  });

  it("makes every member of the party a pick that is in", () => {
    expect(partyPicks([{ name: "Rae", level: 3 }, { level: "x" }])).toEqual([
      { name: "Rae", level: 3, in: true },
      { name: "Character", level: "x", in: true },
    ]);
  });
});
