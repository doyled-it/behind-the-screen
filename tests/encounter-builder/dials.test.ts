import { describe, expect, it } from "vitest";
import type { CatalogCreature } from "../../src/core/encounter-builder/catalog";
import { suggestDials } from "../../src/core/encounter-builder/dials";
import { emptyState } from "../../src/core/encounter-builder/state";
import { build, catalog } from "./helpers";

const under = () =>
  build({
    monsters: [
      { name: "Captain", count: 1 },
      { name: "Bandit", count: 4 },
    ],
  });
// Captain 450 + 4 x Bandit 25 = 550: Low, 351 short of the window (900, 1600].

describe("suggestDials under target", () => {
  const dials = suggestDials(under(), catalog, 50);
  const byId = (id: string) => dials.find((d) => d.id === id);

  it("adds one captain: 550 + 450 = 1000, which is High and on target", () => {
    const d = byId("numbers:more:Captain");
    expect(d?.before).toMatchObject({ totalXp: 550, band: "low", enemyCount: 5 });
    expect(d?.after).toMatchObject({ totalXp: 1000, band: "high", enemyCount: 6 });
    expect(d?.onTarget).toBe(true);
    expect(d?.next.monsters[0]?.count).toBe(2);
  });

  it("adds one bandit: 550 + 25 = 575, still Low and not on target", () => {
    const d = byId("numbers:more:Bandit");
    expect(d?.after).toMatchObject({ totalXp: 575, band: "low", enemyCount: 6 });
    expect(d?.onTarget).toBe(false);
  });

  it("offers a vault creature that is not in the fight: Guard 550 + 50 = 600", () => {
    const d = byId("numbers:add:Guard");
    expect(d?.after.totalXp).toBe(600);
  });

  it("offers no change that lowers XP, and none that passes the High budget of 1600", () => {
    for (const d of dials.filter((x) => x.kind === "numbers" || x.kind === "lair")) {
      expect(d.after.totalXp).toBeGreaterThan(550);
    }
    for (const d of dials) expect(d.after.totalXp).toBeLessThanOrEqual(1600);
    // Wyrm is 1800: 550 + 1800 = 2350 is past High, so it is not offered.
    expect(byId("numbers:add:Wyrm")).toBeUndefined();
  });

  it("makes the bandits tougher: halfway from 11 to 18 is 14.5, rounded to 15", () => {
    const d = dials.find((x) => x.kind === "hp" && x.id.includes("Bandit"));
    expect(d?.next.monsters[1]?.hp).toBe(15);
    // Total HP: 52 + 4 x 11 = 96 before; 52 + 4 x 15 = 112 after. XP and band do not move.
    expect(d?.before.totalHp).toBe(96);
    expect(d?.after.totalHp).toBe(112);
    expect(d?.after.totalXp).toBe(550);
    expect(d?.after.band).toBe("low");
    expect(d?.change).toMatch(/XP and the band do not change/);
    expect(
      dials.some((x) => x.kind === "hp" && x.next.monsters.some((m) => (m.hp ?? 99) < 11)),
    ).toBe(false);
  });

  it("offers half cover for the monsters, with the SRD cover bonuses, and no XP change", () => {
    const d = byId("terrain:cover-monsters");
    expect(d?.next.conditions[0]).toMatchObject({ favours: "monsters" });
    expect(d?.change).toContain("+2 AC and Dexterity saving throws (SRD 5.2.1)");
    expect(d?.after.totalXp).toBe(550);
    expect(byId("terrain:cover-party")).toBeUndefined();
  });

  it("takes the best of each kind before filling up to max", () => {
    const six = suggestDials(under(), catalog);
    expect(six.length).toBeLessThanOrEqual(6);
    const kinds = new Set(six.map((d) => d.kind));
    expect(kinds).toContain("numbers");
    expect(kinds).toContain("hp");
    expect(kinds).toContain("terrain");
  });

  it("puts on-target changes first, then the nearest", () => {
    const six = suggestDials(under(), catalog);
    expect(six[0]?.onTarget).toBe(true);
    const distance = (d: (typeof six)[number]) => Math.abs(d.after.totalXp - 900);
    const off = six.filter((d) => !d.onTarget && d.kind === "numbers");
    for (let i = 1; i < off.length; i++) {
      expect(distance(off[i]!)).toBeGreaterThanOrEqual(distance(off[i - 1]!));
    }
  });
});

describe("suggestDials over target", () => {
  // 4 x Captain = 1800: past High (1600) by 200.
  const state = build({ monsters: [{ name: "Captain", count: 4 }] });
  const dials = suggestDials(state, catalog, 50);

  it("removes one captain: 1800 - 450 = 1350, High and on target", () => {
    const d = dials.find((x) => x.id === "numbers:fewer:Captain");
    expect(d?.before).toMatchObject({ totalXp: 1800, band: "beyond-high" });
    expect(d?.after).toMatchObject({ totalXp: 1350, band: "high" });
    expect(d?.onTarget).toBe(true);
  });

  it("offers only changes that lower XP, and frailer HP and cover for the characters", () => {
    for (const d of dials.filter((x) => x.kind === "numbers")) {
      expect(d.after.totalXp).toBeLessThan(1800);
    }
    // Captain 52 HP, minimum 30: halfway is 41.
    expect(dials.find((x) => x.kind === "hp")?.next.monsters[0]?.hp).toBe(41);
    expect(dials.find((x) => x.id === "terrain:cover-party")).toBeDefined();
    expect(dials.find((x) => x.id === "terrain:cover-monsters")).toBeUndefined();
  });
});

describe("suggestDials on target", () => {
  // 3 x Captain = 1350: High, inside (900, 1600].
  const state = build({ monsters: [{ name: "Captain", count: 3 }] });
  const dials = suggestDials(state, catalog, 50);

  it("offers only changes that stay on target", () => {
    const xpChanging = dials.filter((d) => d.kind === "numbers" || d.kind === "lair");
    for (const d of xpChanging) {
      expect(d.after.totalXp).toBeGreaterThan(900);
      expect(d.after.totalXp).toBeLessThanOrEqual(1600);
    }
    // 1350 - 450 = 900 is Moderate, off target, so removing one is not offered.
    expect(dials.find((x) => x.id === "numbers:fewer:Captain")).toBeUndefined();
    // 1350 + 450 = 1800 is past High, so adding one is not offered.
    expect(dials.find((x) => x.id === "numbers:more:Captain")).toBeUndefined();
  });

  it("offers both HP directions, both covers and difficult terrain", () => {
    const hp = dials.filter((d) => d.kind === "hp").map((d) => d.next.monsters[0]?.hp);
    expect(hp).toContain(61); // (52 + 70) / 2
    expect(hp).toContain(41); // (52 + 30) / 2
    const ids = dials.map((d) => d.id);
    expect(ids).toContain("terrain:cover-monsters");
    expect(ids).toContain("terrain:cover-party");
    expect(ids).toContain("terrain:difficult");
  });
});

describe("suggestDials lair and overrides", () => {
  it("offers the lair at the next CR up: Wyrm CR 5 is 1800, CR 6 is 2300", () => {
    // Wyrm alone is past High for this party, so a lair that raises it is not offered.
    const past = suggestDials(build({ monsters: [{ name: "Wyrm", count: 1 }] }), catalog, 50);
    expect(past.find((x) => x.kind === "lair")).toBeUndefined();
    // A CR 3 creature (700) with a lair lands at CR 4 (1,100), inside the window.
    const lair: CatalogCreature[] = [
      { name: "Hag", path: "h.md", cr: 3, statHp: 80, lairActions: ["Mist"] },
    ];
    const d = suggestDials(build({ monsters: [{ name: "Hag", count: 1 }] }), lair, 50).find(
      (x) => x.kind === "lair",
    );
    expect(d?.before.totalXp).toBe(700);
    expect(d?.after.totalXp).toBe(1100);
    expect(d?.next.monsters[0]).toMatchObject({ inLair: true });
    expect(d?.next.monsters[0]?.lairXp).toBeUndefined();
  });

  it("offers the reverse when already in the lair", () => {
    const state = build({ monsters: [{ name: "Wyrm", count: 1, inLair: true, lairXp: 2300 }] });
    const d = suggestDials(state, catalog, 50).find((x) => x.kind === "lair");
    expect(d?.before.totalXp).toBe(2300);
    expect(d?.after.totalXp).toBe(1800);
    expect(d?.next.monsters[0]?.inLair).toBeFalsy();
  });

  it("never removes the last line", () => {
    const dials = suggestDials(build({ monsters: [{ name: "Captain", count: 1 }] }), catalog, 50);
    expect(dials.find((d) => d.id === "numbers:fewer:Captain")).toBeUndefined();
  });

  it("offers a way back to the stat block HP", () => {
    const state = build({ monsters: [{ name: "Bandit", count: 4, hp: 14 }] });
    const d = suggestDials(state, catalog, 50).find((x) => x.id === "hp:reset:Bandit");
    expect(d?.next.monsters[0]?.hp).toBeUndefined();
    expect(d?.title).toMatch(/stat block/i);
  });

  it("skips a cover already on the list", () => {
    const state = build({
      monsters: [{ name: "Bandit", count: 4 }],
      conditions: [{ name: "Half cover for the monsters", favours: "monsters" }],
    });
    expect(
      suggestDials(state, catalog, 50).find((x) => x.id === "terrain:cover-monsters"),
    ).toBeUndefined();
  });
});

describe("suggestDials safety", () => {
  it("does not mutate the state", () => {
    const state = under();
    const before = JSON.stringify(state);
    const dials = suggestDials(state, catalog, 50);
    expect(JSON.stringify(state)).toBe(before);
    for (const d of dials) expect(d.next).not.toBe(state);
  });

  it("gives no dials, and does not throw, with no party", () => {
    const state = { ...emptyState([], null), monsters: [{ name: "Captain", count: 1 }] };
    expect(suggestDials(state, catalog)).toEqual([]);
  });

  it("does not throw on an unknown creature", () => {
    const state = build({ monsters: [{ name: "Mystery", count: 2 }] });
    expect(() => suggestDials(state, catalog)).not.toThrow();
  });
});

describe("suggestDials wording and HP direction", () => {
  it("names the creature once and gives the new count", () => {
    const dials = suggestDials(build({ monsters: [{ name: "Bandit", count: 4 }] }), catalog, 20);
    const more = dials.find((d) => d.id === "numbers:more:Bandit");
    expect(more?.change).toBe("Bandit: 4 becomes 5, 25 XP more.");
  });

  it("never calls lower HP tougher when the stat block is outside its hit dice", () => {
    // 50 HP written on a 2d8 creature (maximum 16): halfway to the maximum would be 33.
    // 3 x 450 = 1350 XP is on target, so both directions are candidates.
    const odd = [
      {
        name: "Odd",
        path: "o.md",
        cr: 2,
        statHp: 50,
        hpRange: { min: 2, max: 16 },
        lairActions: [],
      },
    ];
    const dials = suggestDials(build({ monsters: [{ name: "Odd", count: 3 }] }), odd, 20);
    expect(dials.find((d) => d.id === "hp:tougher:Odd")).toBeUndefined();
    expect(dials.find((d) => d.id === "hp:frailer:Odd")?.next.monsters[0]?.hp).toBe(26);
  });
});

describe("what a dial claims", () => {
  // 3 x Captain = 1350 XP, on target, so HP and terrain dials are offered beside the numbers.
  const dials = suggestDials(build({ monsters: [{ name: "Captain", count: 3 }] }), catalog, 50);

  it("says it lands on target only when it changes the XP", () => {
    expect(dials.find((d) => d.kind === "hp")?.onTarget).toBe(false);
    expect(dials.find((d) => d.kind === "terrain")?.onTarget).toBe(false);
    expect(dials.find((d) => d.id === "numbers:more:Bandit")).toBeUndefined();
    expect(dials.find((d) => d.id === "numbers:add:Guard")?.onTarget).toBe(true);
  });

  it("does not repeat the XP total as a driver it adds or clears", () => {
    const lines = dials.flatMap((d) => [...d.driversAdded, ...d.driversCleared]);
    expect(lines.filter((l) => l.includes("against the party budget"))).toEqual([]);
  });
});

describe("suggestDials with no creature yet", () => {
  it("offers only creatures to add: cover and terrain mean nothing without a fight", () => {
    const dials = suggestDials(build(), catalog, 50);
    expect(dials.length).toBeGreaterThan(0);
    expect(dials.every((d) => d.id.startsWith("numbers:add:"))).toBe(true);
  });
});
