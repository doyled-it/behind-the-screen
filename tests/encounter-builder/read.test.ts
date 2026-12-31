import { describe, expect, it } from "vitest";
import type { CatalogCreature } from "../../src/core/encounter-builder/catalog";
import { BAND_TEXT, readBuild, targetWindow } from "../../src/core/encounter-builder/read";
import {
  emptyState,
  type BuilderState,
  type PartyPick,
} from "../../src/core/encounter-builder/state";

// Four characters at level 3. SRD budget per character at level 3: Low 150, Moderate 225, High 400.
// Party: Low 600, Moderate 900, High 1600.
const party: PartyPick[] = ["A", "B", "C", "D"].map((name) => ({ name, level: 3, in: true }));
const catalog: CatalogCreature[] = [
  { name: "Captain", path: "c.md", cr: 2, lairActions: [] }, // CR 2 = 450 XP
  { name: "Bandit", path: "b.md", cr: 0.125, lairActions: [] }, // CR 1/8 = 25 XP
  { name: "Wyrm", path: "w.md", cr: 5, lairActions: ["Tremor"] }, // CR 5 = 1800 XP
  {
    name: "Homebrew",
    path: "h.md",
    estimate: {
      cr: 1,
      reasoning: [],
      assumptions: [],
      estimate: { cr: 1, reasoning: ["Estimated, not published: CR 1."] }, // CR 1 = 200 XP
    },
    lairActions: [],
  },
];
const base = (over: Partial<BuilderState>): BuilderState => ({
  ...emptyState(party, null),
  ...over,
});

describe("targetWindow", () => {
  const budget = { low: 600, moderate: 900, high: 1600 };
  it("is the band the aim names", () => {
    expect(targetWindow(budget, "high")).toEqual({ above: 900, upTo: 1600 });
    expect(targetWindow(budget, "moderate")).toEqual({ above: 600, upTo: 900 });
    expect(targetWindow(budget, "low")).toEqual({ above: 0, upTo: 600 });
  });
});

describe("readBuild", () => {
  it("rates Captain + 4 bandits as low and 351 XP short of the high window", () => {
    // 450 + 4 * 25 = 550 <= 600 (Low). Aim high needs 901; 901 - 550 = 351 short.
    const r = readBuild(
      base({
        monsters: [
          { name: "Captain", count: 1 },
          { name: "Bandit", count: 4 },
        ],
      }),
      catalog,
    );
    expect(r.rating.band).toBe("low");
    expect(r.rating.totalXp).toBe(550);
    expect(r.offTarget).toBe(-351);
    expect(r.target).toEqual({ above: 900, upTo: 1600 });
    expect(r.enemyCount).toBe(5);
    expect(r.lines.map((l) => [l.xpEach, l.xpTotal, l.from])).toEqual([
      [450, 450, "published"],
      [25, 100, "published"],
    ]);
  });

  it("is 0 off target inside the window and positive past it", () => {
    // 2 x 450 = 900, not over 900, so still Moderate: 901 needed, 1 short.
    expect(readBuild(base({ monsters: [{ name: "Captain", count: 2 }] }), catalog).offTarget).toBe(
      -1,
    );
    // 3 x 450 = 1350, inside (900, 1600].
    expect(readBuild(base({ monsters: [{ name: "Captain", count: 3 }] }), catalog).offTarget).toBe(
      0,
    );
    // 4 x 450 = 1800 is 200 over 1600.
    const over = readBuild(base({ monsters: [{ name: "Captain", count: 4 }] }), catalog);
    expect(over.rating.band).toBe("beyond-high");
    expect(over.offTarget).toBe(200);
  });

  it("a published cr beats a typed cr", () => {
    // Captain is CR 2 (450). The typed CR 10 is ignored.
    const r = readBuild(base({ monsters: [{ name: "Captain", count: 1, cr: "10" }] }), catalog);
    expect(r.lines[0]).toMatchObject({ xpEach: 450, from: "published" });
  });

  it("uses an estimate and raises the estimated-cr driver", () => {
    // Estimated CR 1 = 200 XP.
    const r = readBuild(base({ monsters: [{ name: "Homebrew", count: 2 }] }), catalog);
    expect(r.lines[0]).toMatchObject({ xpEach: 200, xpTotal: 400, from: "estimate" });
    expect(r.rating.drivers.map((d) => d.id)).toContain("estimated-cr");
  });

  it("a typed cr overrides the estimate", () => {
    // Typed CR 2 = 450 XP instead of the estimated 200.
    const r = readBuild(base({ monsters: [{ name: "Homebrew", count: 1, cr: "2" }] }), catalog);
    expect(r.lines[0]).toMatchObject({ xpEach: 450, from: "typed" });
  });

  it("uses lair xp only when inLair is on", () => {
    // Wyrm CR 5 = 1800; the next CR up, 6 = 2300.
    const off = readBuild(base({ monsters: [{ name: "Wyrm", count: 1, lairXp: 2300 }] }), catalog);
    expect(off.rating.totalXp).toBe(1800);
    const on = readBuild(
      base({ monsters: [{ name: "Wyrm", count: 1, inLair: true, lairXp: 2300 }] }),
      catalog,
    );
    expect(on.rating.totalXp).toBe(2300);
    expect(on.lines[0]).toMatchObject({ from: "published", lair: true });
    const ids = on.rating.drivers.map((d) => d.id);
    expect(ids).not.toContain("lair");
  });

  it("derives the lair xp from the CR when the DM typed none", () => {
    const r = readBuild(base({ monsters: [{ name: "Wyrm", count: 1, inLair: true }] }), catalog);
    expect(r.rating.totalXp).toBe(2300);
    expect(r.rating.drivers.some((d) => d.id === "lair")).toBe(false);
  });

  it("flags a lair that cannot raise the xp as a caution and counts normal xp", () => {
    const noCr: CatalogCreature[] = [{ name: "Wyrm", path: "w.md", lairActions: ["Tremor"] }];
    const r = readBuild(
      base({ monsters: [{ name: "Wyrm", count: 1, cr: "zzz", inLair: true }] }),
      noCr,
    );
    expect(r.rating.drivers.find((d) => d.id === "lair")?.severity).toBe("caution");
  });

  it("adds a hazard with xp 200 to totalXp and not creatureXp", () => {
    // 450 creature + 200 typed hazard = 650.
    const r = readBuild(
      base({
        monsters: [{ name: "Captain", count: 1 }],
        conditions: [{ name: "Rotten bridge", favours: "monsters", xp: 200 }],
      }),
      catalog,
    );
    expect(r.rating.creatureXp).toBe(450);
    expect(r.rating.extraXp).toBe(200);
    expect(r.rating.totalXp).toBe(650);
    expect(r.rating.extras[0]?.reasons?.join(" ")).toContain("Your number: 200 XP.");
    expect(r.rating.drivers.map((d) => d.id)).toContain("terrain-tilt");
  });

  it("counts no xp for a hazard without a number and says so", () => {
    const r = readBuild(
      base({
        monsters: [{ name: "Captain", count: 1 }],
        conditions: [{ name: "Fog", favours: "both" }],
      }),
      catalog,
    );
    expect(r.rating.totalXp).toBe(450);
    expect(r.rating.extras[0]?.reasons?.join(" ")).toContain(
      "No XP is counted: the SRD gives none.",
    );
  });

  it("an unknown creature makes the read incomplete and does not throw", () => {
    const r = readBuild(base({ monsters: [{ name: "Mystery", count: 2 }] }), catalog);
    expect(r.rating.complete).toBe(false);
    expect(r.lines[0]?.from).toBe("unknown");
    expect(r.totalHp).toBeUndefined();
  });

  it("an empty party does not throw and has no target", () => {
    const r = readBuild(
      { ...emptyState([], null), monsters: [{ name: "Captain", count: 1 }] },
      catalog,
    );
    expect(r.rating.band).toBe("unrated");
    expect(r.target).toBeUndefined();
    expect(r.offTarget).toBe(0);
  });

  it("leaves out party members that are not in", () => {
    const r = readBuild(
      base({
        party: party.map((p, i) => ({ ...p, in: i === 0 })),
        monsters: [{ name: "Captain", count: 1 }],
      }),
      catalog,
    );
    // One level 3 character: High budget 400; 450 is past it.
    expect(r.rating.party.size).toBe(1);
    expect(r.rating.band).toBe("beyond-high");
  });

  it("counts a hand-typed count as typed, and reads nonsense as 1", () => {
    const r = readBuild(base({ monsters: [{ name: "Bandit", count: 120 }] }), catalog);
    expect(r.enemyCount).toBe(120);
    expect(r.rating.totalXp).toBe(3000); // 120 * 25
    const bad = readBuild(base({ monsters: [{ name: "Bandit", count: Infinity }] }), catalog);
    expect(bad.enemyCount).toBe(1);
  });

  it("sums HP and flags an override", () => {
    const withHp: CatalogCreature[] = [{ ...catalog[1]!, statHp: 11 }];
    // 4 bandits at an override of 14 HP: 4 * 14 = 56. Stat block would be 44.
    const r = readBuild(base({ monsters: [{ name: "Bandit", count: 4, hp: 14 }] }), withHp);
    expect(r.totalHp).toBe(56);
    expect(r.lines[0]).toMatchObject({ statHp: 11, hpEach: 14 });
    const d = r.rating.drivers.find((x) => x.id === "adjusted-hp");
    expect(d?.severity).toBe("info");
    // XP is unchanged by HP: 4 * 25 = 100.
    expect(r.rating.totalXp).toBe(100);
    const plain = readBuild(base({ monsters: [{ name: "Bandit", count: 4 }] }), withHp);
    expect(plain.totalHp).toBe(44);
    expect(plain.rating.drivers.map((x) => x.id)).not.toContain("adjusted-hp");
  });

  it("names Past High for beyond-high", () => {
    expect(BAND_TEXT["beyond-high"].title).toBe("Past High");
    for (const t of Object.values(BAND_TEXT)) expect(t.meaning.length).toBeGreaterThan(0);
  });
});

describe("a terrain or hazard entry as a driver", () => {
  it("is named by what the DM typed, without an engine prefix", () => {
    const r = readBuild(
      base({
        monsters: [{ name: "Captain", count: 1 }],
        conditions: [{ name: "Rising water", text: "", favours: "both" }],
      }),
      catalog,
    );
    const summaries = r.rating.drivers.map((d) => d.summary);
    expect(summaries).toContain("Rising water");
    expect(summaries.filter((s) => s.startsWith("Extra:"))).toEqual([]);
  });
});
