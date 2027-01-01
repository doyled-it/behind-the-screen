import { describe, expect, it } from "vitest";
import {
  duplicateCreatures,
  hpRange,
  creatureCatalog,
  type CatalogCreature,
} from "../../src/core/encounter-builder/catalog";
import { suggestDials } from "../../src/core/encounter-builder/dials";
import { specOf, stateFromSpec } from "../../src/core/encounter-builder/builder-rating";
import { noteBody } from "../../src/core/encounter-builder/output";
import { readBuild } from "../../src/core/encounter-builder/read";
import {
  emptyState,
  partyFromContext,
  refreshParty,
  wholeCount,
  type BuilderState,
  type PartyPick,
} from "../../src/core/encounter-builder/state";
import { findCampaigns } from "../../src/core/campaigns";
import type { NoteEntry } from "../../src/core/note-index";
import type { CampaignContext } from "../../src/core/post-session/context";

const lvl = (n: number, count: number): PartyPick[] =>
  Array.from({ length: count }, (_, i) => ({ name: `P${i}`, level: n, in: true }));
// Four level 5 characters: Low 1,000, Moderate 1,500... read from the engine in each test.
const party5 = lvl(5, 4);
const state = (monsters: BuilderState["monsters"], party = party5): BuilderState => ({
  ...emptyState(party, null),
  monsters,
});

const homebrew: CatalogCreature = {
  name: "Mossy",
  path: "m.md",
  estimate: {
    cr: 2,
    reasoning: [],
    assumptions: [],
    estimate: { cr: 2, reasoning: ["Estimated, not published: CR 2."] },
  },
  lairActions: ["Roots"],
};
const dragon: CatalogCreature = {
  name: "Dragon",
  path: "d.md",
  cr: 8,
  statHp: 200,
  lairActions: ["Quake"],
};

describe("F1 party excludes the dead and retired", () => {
  it("drops dead and retired characters", () => {
    const pc = (name: string, fm: Record<string, unknown>) => ({ path: `${name}.md`, name, fm });
    const ctx = {
      pcs: [
        pc("Ann", { level: 5 }),
        pc("Bo", { level: 5, "bts-status": "dead" }),
        pc("Cy", { level: 5, "bts-status": "retired" }),
        pc("Di", { level: 5, "bts-status": "active" }),
      ],
    } as unknown as CampaignContext;
    expect(partyFromContext(ctx).map((p) => p.name)).toEqual(["Ann", "Di"]);
  });
});

describe("F2 lair XP follows the CR in use", () => {
  it("derives the lair XP from the CR the DM types later", () => {
    const m = { name: "Mossy", count: 1, inLair: true };
    const est = readBuild(state([m]), [homebrew]);
    expect(est.lines[0]?.xpEach).toBe(700); // estimated CR 2, one step up is CR 3
    const typed = readBuild(state([{ ...m, cr: "10" }]), [homebrew]);
    expect(typed.lines[0]?.xpEach).toBe(7200); // CR 11
    expect(typed.lines[0]?.cr).toBe(10);
  });

  it("uses a lair XP the DM typed", () => {
    const r = readBuild(state([{ name: "Mossy", count: 1, inLair: true, lairXp: 999 }]), [
      homebrew,
    ]);
    expect(r.lines[0]?.xpEach).toBe(999);
  });
});

describe("F3 a lair line keeps its CR", () => {
  it("keeps the CR and the high CR warning", () => {
    const off = readBuild(state([{ name: "Dragon", count: 1 }]), [dragon]);
    const on = readBuild(state([{ name: "Dragon", count: 1, inLair: true }]), [dragon]);
    expect(on.lines[0]?.cr).toBe(8);
    expect(on.lines[0]?.lair).toBe(true);
    expect(on.rating.drivers.map((d) => d.id)).toContain("powerful-creature");
    expect(off.rating.drivers.map((d) => d.id)).toContain("powerful-creature");
    expect(on.rating.totalXp).toBeGreaterThan(off.rating.totalXp);
  });
});

describe("F4 an estimate stays an estimate in its lair", () => {
  it("keeps the origin for the badge, the driver and the note", () => {
    const s = state([{ name: "Mossy", count: 1, inLair: true }]);
    const r = readBuild(s, [homebrew]);
    expect(r.lines[0]).toMatchObject({ from: "estimate", lair: true, cr: 2, xpEach: 700 });
    expect(r.rating.drivers.some((d) => /estimate/i.test(d.summary))).toBe(true);
    expect(noteBody(s, r)).toContain("## Estimated challenge");
  });
});

describe("M1 the lair never lowers XP", () => {
  const withXp: CatalogCreature = { ...dragon, name: "Brute", cr: 2, xp: 900, lairActions: ["x"] };
  it("keeps the XP in use when the next CR step is lower", () => {
    const r = readBuild(state([{ name: "Brute", count: 1, inLair: true }]), [withXp]);
    expect(r.lines[0]?.xpEach).toBe(900);
  });
  it("does not offer the lair dial then", () => {
    const dials = suggestDials(state([{ name: "Brute", count: 1 }]), [withXp]);
    expect(dials.map((d) => d.id)).not.toContain("lair:Brute");
  });
});

describe("F9 the lair dial follows the XP direction", () => {
  it("is not offered when the fight is already past the aim", () => {
    const s = state([{ name: "Dragon", count: 1 }], lvl(5, 3)); // CR 8 = 3,900 XP, High is 3,300
    const read = readBuild(s, [dragon]);
    expect(read.offTarget).toBeGreaterThan(0);
    const dials = suggestDials(s, [dragon]);
    expect(dials.map((d) => d.id)).not.toContain("lair:Dragon");
  });
  it("offers 'outside its lair' when the lair pushes the fight over", () => {
    const s = state([{ name: "Dragon", count: 1, inLair: true }], lvl(5, 3));
    const ids = suggestDials(s, [dragon]).map((d) => d.id);
    expect(ids).toContain("lair:Dragon");
  });
});

describe("F10 an unknown XP is not on target", () => {
  it("never says a dial lands on target", () => {
    const party = lvl(3, 4); // Moderate 900, High 1,600
    const s = {
      ...emptyState(party, null),
      monsters: [
        { name: "Captain", count: 3 }, // 1,350 XP
        { name: "Mystery", count: 2 },
      ],
    };
    const cat: CatalogCreature[] = [
      { name: "Captain", path: "c.md", cr: 2, lairActions: [] },
      { name: "Bandit", path: "b.md", cr: 0.125, lairActions: [] },
    ];
    const dials = suggestDials(s, cat);
    expect(dials.length).toBeGreaterThan(0);
    expect(dials.every((d) => !d.onTarget)).toBe(true);
  });
});

describe("M2 counts above 99", () => {
  it("keeps a hand-typed count", () => {
    expect(wholeCount(120)).toBe(120);
    const spec = specOf(state([{ name: "Rat", count: 120 }]));
    expect(spec.creatures[0]?.count).toBe(120);
    const back = stateFromSpec({ name: "x", creatures: [{ name: "Rat", count: 120 }] }, party5);
    expect(back.monsters[0]?.count).toBe(120);
  });
});

describe("M4 a blank hazard is skipped", () => {
  it("adds nothing to the note or the drivers", () => {
    const s = {
      ...state([{ name: "Dragon", count: 1 }]),
      conditions: [{ name: "", favours: "monsters" as const }],
    };
    const r = readBuild(s, [dragon]);
    expect(noteBody(s, r)).not.toContain("Terrain");
    expect(r.rating.drivers.map((d) => d.id)).not.toContain("terrain-tilt");
  });
});

describe("M6 HP text", () => {
  it("reads a Unicode minus", () => {
    expect(hpRange("3d6 \u2212 3")).toEqual({ min: 1, max: 15 });
  });
  it("does not read the dice count as HP", () => {
    const entry = (hp: unknown): NoteEntry => ({
      path: "c/creatures/X.md",
      frontmatter: { statblock: true, "bts-type": "creature", cr: 1, hp },
    });
    const camp = findCampaigns([
      {
        path: "c/C.md",
        frontmatter: { "bts-type": "campaign", "bts-id": "c" },
      },
    ])[0]!;
    const [c] = creatureCatalog([entry("2d8 + 2")], camp, [camp]);
    expect(c?.statHp).toBeUndefined();
    const [d] = creatureCatalog([entry("13 (2d8 + 4)")], camp, [camp]);
    expect(d?.statHp).toBe(13);
  });
});

describe("M7 two creature notes with one name", () => {
  const a: CatalogCreature = { name: "Goblin", path: "a/Goblin.md", cr: 0.25, lairActions: [] };
  const b: CatalogCreature = { name: "goblin", path: "b/Goblin.md", cr: 1, lairActions: [] };
  it("names the one that is used", () => {
    expect(duplicateCreatures([a, b])).toEqual([
      { name: "Goblin", used: "a/Goblin.md", others: ["b/Goblin.md"] },
    ]);
    expect(duplicateCreatures([a])).toEqual([]);
  });
  it("offers one dial card for the name", () => {
    const dials = suggestDials(state([{ name: "Dragon", count: 1 }], lvl(5, 4)), [dragon, a, b]);
    const ids = dials.map((d) => d.id).filter((id) => id.startsWith("numbers:add:"));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("M8 an estimate with no CR keeps its reason", () => {
  it("stores the result", () => {
    const entry = {
      path: "c/creatures/Blank.md",
      frontmatter: { statblock: true, "bts-type": "creature" },
    } as unknown as NoteEntry;
    const camp = findCampaigns([
      {
        path: "c/C.md",
        frontmatter: { "bts-type": "campaign", "bts-id": "c" },
      },
    ])[0]!;
    const [c] = creatureCatalog([entry], camp, [camp]);
    expect(c?.estimate).toBeDefined();
    expect(c?.estimate?.cr).toBeUndefined();
  });
});

describe("F8 refreshParty", () => {
  it("takes current levels, adds new characters ticked, drops the gone, keeps ticks and guests", () => {
    const saved: PartyPick[] = [
      { name: "A", level: 2, in: false },
      { name: "B", level: 2, in: true },
      { name: "Gone", level: 2, in: true },
      { name: "Guest", level: 4, in: false, guest: true },
    ];
    const current: PartyPick[] = [
      { name: "A", level: 3, in: true },
      { name: "b", level: 3, in: true },
      { name: "New", level: 1, in: true },
    ];
    expect(refreshParty(saved, current)).toEqual([
      { name: "A", level: 3, in: false },
      { name: "b", level: 3, in: true },
      { name: "New", level: 1, in: true },
      { name: "Guest", level: 4, in: false, guest: true },
    ]);
  });
});
