import { describe, expect, it } from "vitest";
import {
  MANY_CREATURES_PER_CHARACTER,
  MAX_STAT_BLOCKS,
  buildDrivers,
} from "../../src/core/encounters/drivers";
import { rateEncounter } from "../../src/core/encounters/rate";
import type { CreatureInput, Driver, EncounterInput } from "../../src/core/encounters/types";

const party = (level: number, size: number) => Array.from({ length: size }, () => ({ level }));
const rate = (input: EncounterInput) => rateEncounter(input);
const ids = (input: EncounterInput) => rate(input).drivers.map((d) => d.id);
const findAll = (input: EncounterInput, id: string) =>
  rate(input).drivers.filter((d) => d.id === id);
const findOne = (input: EncounterInput, id: string): Driver => {
  const found = findAll(input, id);
  if (found.length !== 1 || !found[0]) throw new Error(`expected one ${id}, got ${found.length}`);
  return found[0];
};
const mob = (name: string, count: number, cr: unknown = 0.25): CreatureInput => ({
  name,
  count,
  cr,
});

describe("constants", () => {
  it("exports the thresholds", () => {
    expect(MANY_CREATURES_PER_CHARACTER).toBe(2);
    expect(MAX_STAT_BLOCKS).toBe(3);
  });
});

describe("xp-vs-budget", () => {
  const input: EncounterInput = { party: party(3, 4), creatures: [{ name: "Ogre", xp: 900 }] };

  it("reports the figures and shares", () => {
    const d = findOne(input, "xp-vs-budget");
    expect(d).toMatchObject({
      severity: "info",
      source: "srd",
      section: "Combat Encounter Difficulty",
      dial: "xp",
    });
    expect(d.numbers).toEqual({
      totalXp: 900,
      low: 600,
      moderate: 900,
      high: 1600,
      shareOfLow: "150%",
      shareOfModerate: "100%",
      shareOfHigh: "56%",
      xpToNextBand: 1,
    });
    expect(d.reason).toContain("900");
    expect(d.reason).toContain("moderate");
  });

  it("is first and omits xpToNextBand past the High budget", () => {
    const r = rate({ party: party(3, 4), creatures: [{ name: "Big", xp: 5000 }] });
    expect(r.drivers[0]!.id).toBe("xp-vs-budget");
    expect(r.drivers[0]!.numbers).not.toHaveProperty("xpToNextBand");
  });

  it("computes the distance from trivial to low", () => {
    const d = findOne(
      { party: party(3, 4), creatures: [{ name: "Rat", xp: 100 }] },
      "xp-vs-budget",
    );
    expect(d.numbers.xpToNextBand).toBe(200); // ceil(0.5 * 600) = 300
  });
});

describe("many-creatures", () => {
  it("does not fire at 8 creatures for 4 characters", () => {
    expect(ids({ party: party(5, 4), creatures: [mob("Rat", 8)] })).not.toContain("many-creatures");
  });

  it("fires as a caution at 9 creatures for 4 characters", () => {
    const d = findOne(
      { party: party(5, 4), creatures: [mob("Rat", 5), mob("Bat", 4)] },
      "many-creatures",
    );
    expect(d).toMatchObject({
      severity: "caution",
      source: "srd",
      section: "Troubleshooting: Many Creatures",
      dial: "creature-count",
    });
    expect(d.numbers).toEqual({ creatures: 9, partySize: 4, limit: 8, lowCr: 9 });
    expect(d.reason).toContain("9");
    expect(d.reason).not.toMatch(/levels 1 and 2/);
  });

  it("is a warning when a character is level 1 or 2", () => {
    const d = findOne({ party: party(1, 4), creatures: [mob("Rat", 9, 1)] }, "many-creatures");
    expect(d.severity).toBe("warning");
    expect(d.numbers.lowCr).toBe(0);
    expect(d.reason).toMatch(/levels 1 and 2/);
  });
});

describe("powerful-creature", () => {
  it("is a warning for a creature above the party level", () => {
    const d = findOne(
      { party: [{ level: 3 }, { level: 3 }, { level: 5 }], creatures: [{ name: "Troll", cr: 5 }] },
      "powerful-creature",
    );
    expect(d).toMatchObject({
      severity: "warning",
      source: "srd",
      section: "Troubleshooting: Powerful Creatures",
      dial: "creature-cr",
      creatures: ["Troll"],
    });
    expect(d.numbers).toEqual({ cr: "5", partyLevel: 3, belowCr: 2 });
  });

  it("formats fractional CR", () => {
    const d = findOne(
      { party: party(0.0 + 1, 1).map(() => ({ level: 1 })), creatures: [{ name: "Troll", cr: 2 }] },
      "powerful-creature",
    );
    expect(d.numbers.cr).toBe("2");
  });

  it("does not give the warning when CR equals the party level", () => {
    const found = findAll(
      { party: party(3, 4), creatures: [{ name: "Ogre", cr: 3 }] },
      "powerful-creature",
    );
    expect(found.filter((d) => d.severity === "warning")).toEqual([]);
  });

  it("gives an info driver in a mixed party where only a low level is below the CR", () => {
    const found = findAll(
      { party: [{ level: 2 }, { level: 2 }, { level: 6 }], creatures: [{ name: "Ogre", cr: 3 }] },
      "powerful-creature",
    );
    expect(found).toHaveLength(1);
    expect(found[0]!.severity).toBe("info");
    expect(found[0]!.numbers).toEqual({ cr: "3", partyLevel: 3, belowCr: 2 });
    expect(found[0]!.creatures).toEqual(["Ogre"]);
  });

  it("gives one driver per creature and skips creatures with no CR", () => {
    const found = findAll(
      {
        party: party(3, 4),
        creatures: [
          { name: "A", cr: 5 },
          { name: "B", cr: 6 },
          { name: "C", xp: 10 },
        ],
      },
      "powerful-creature",
    );
    expect(found.map((d) => d.creatures)).toEqual([["A"], ["B"]]);
  });
});

describe("stat-block-count", () => {
  const four = [mob("A", 1), mob("B", 1), mob("C", 1), mob("D", 1)];

  it("does not fire at 3 stat blocks", () => {
    expect(ids({ party: party(5, 4), creatures: four.slice(0, 3) })).not.toContain(
      "stat-block-count",
    );
  });

  it("fires at 4 stat blocks", () => {
    const d = findOne({ party: party(5, 4), creatures: four }, "stat-block-count");
    expect(d).toMatchObject({
      severity: "caution",
      source: "srd",
      section: "Troubleshooting: Number of Stat Blocks",
      dial: "stat-blocks",
      creatures: ["A", "B", "C", "D"],
    });
    expect(d.numbers).toEqual({ statBlocks: 4, limit: 3 });
  });

  it("merges names ignoring case and spaces, and skips a count of 0", () => {
    const creatures = [mob("Orc", 1), mob(" orc ", 1), mob("B", 1), mob("C", 1), mob("D", 0)];
    expect(ids({ party: party(5, 4), creatures })).not.toContain("stat-block-count");
  });
});

describe("cr-zero-crowd", () => {
  it("does not fire at 4 CR 0 creatures for 4 characters", () => {
    expect(ids({ party: party(5, 4), creatures: [mob("Rat", 4, 0)] })).not.toContain(
      "cr-zero-crowd",
    );
  });

  it("fires at 5", () => {
    const d = findOne(
      { party: party(5, 4), creatures: [mob("Rat", 3, 0), mob("Cat", 2, 0)] },
      "cr-zero-crowd",
    );
    expect(d).toMatchObject({ severity: "caution", source: "engine", dial: "creature-count" });
    expect(d.numbers).toEqual({ crZero: 5, partySize: 4 });
  });
});

describe("under-budget", () => {
  it("fires in the trivial band", () => {
    const d = findOne(
      { party: party(3, 4), creatures: [{ name: "Rat", xp: 100 }] },
      "under-budget",
    );
    expect(d).toMatchObject({ severity: "info", source: "engine", dial: "xp" });
    expect(d.numbers).toEqual({ totalXp: 100, low: 600, shareOfLow: "17%" });
  });

  it("does not fire in the low band", () => {
    expect(ids({ party: party(3, 4), creatures: [{ name: "Rat", xp: 300 }] })).not.toContain(
      "under-budget",
    );
  });
});

describe("party-spread", () => {
  it("fires when levels differ", () => {
    const d = findOne(
      { party: [{ level: 2 }, { level: 3 }, { level: 3 }], creatures: [{ name: "A", xp: 100 }] },
      "party-spread",
    );
    expect(d).toMatchObject({ severity: "info", source: "engine" });
    expect(d.numbers).toEqual({ minLevel: 2, maxLevel: 3, meanLevel: "2.7", partyLevel: 2 });
  });

  it("does not fire for equal levels", () => {
    expect(ids({ party: party(3, 3), creatures: [{ name: "A", xp: 100 }] })).not.toContain(
      "party-spread",
    );
  });
});

describe("estimated-cr", () => {
  const estimated: CreatureInput = {
    name: "Homebrew",
    count: 2,
    estimate: { cr: 1, reasoning: ["Matches a CR 1 bruiser.", "Low damage."] },
  };

  it("gives one driver with the reasoning verbatim", () => {
    const found = findAll(
      { party: party(3, 4), creatures: [estimated, { name: "Orc", cr: 1 }] },
      "estimated-cr",
    );
    expect(found).toHaveLength(1);
    const d = found[0]!;
    expect(d).toMatchObject({
      severity: "info",
      source: "engine",
      dial: "creature-cr",
      creatures: ["Homebrew"],
    });
    expect(d.numbers).toEqual({ estimated: 1, estimatedXp: 400, shareOfTotal: "67%" });
    expect(d.reason).toContain("Matches a CR 1 bruiser.");
    expect(d.reason).toContain("Low damage.");
  });

  it("does not fire without an estimate", () => {
    expect(ids({ party: party(3, 4), creatures: [{ name: "Orc", cr: 1 }] })).not.toContain(
      "estimated-cr",
    );
  });
});

describe("extra", () => {
  it("gives one driver per extra", () => {
    const found = findAll(
      {
        party: party(3, 4),
        creatures: [{ name: "Orc", cr: 1 }],
        extras: [
          {
            id: "trap",
            label: "Pit trap",
            kind: "hazard",
            xp: 50,
            reasons: ["It is deep.", "It is dark."],
          },
          { id: "fog", label: "Fog", kind: "environment" },
        ],
      },
      "extra",
    );
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ severity: "info", source: "engine", dial: "xp" });
    expect(found[0]!.numbers).toEqual({ xp: 50, kind: "hazard", label: "Pit trap" });
    expect(found[0]!.reason).toBe("It is deep. It is dark.");
    expect(found[1]!.numbers).toEqual({ xp: 0, kind: "environment", label: "Fog" });
    expect(found[1]!.reason).toContain("Fog");
    expect(found[1]!.reason).toContain("environment");
  });
});

describe("no party", () => {
  it("fires only estimated-cr and extra", () => {
    const r = rate({
      party: [],
      creatures: [
        { name: "Homebrew", estimate: { cr: 1, reasoning: ["Because."] } },
        mob("Rat", 20, 0),
        { name: "Troll", cr: 5 },
      ],
      extras: [{ id: "x", label: "Trap", kind: "hazard" }],
    });
    expect(r.drivers.map((d) => d.id)).toEqual(["estimated-cr", "extra"]);
  });
});

describe("driver order", () => {
  it("follows the documented order", () => {
    const r = rate({
      party: [{ level: 1 }, { level: 2 }, { level: 2 }],
      creatures: [
        mob("A", 7, 0),
        { name: "B", cr: 5 },
        mob("C", 1),
        mob("D", 1),
        { name: "H", estimate: { cr: 1, reasoning: ["r"] } },
      ],
      extras: [{ id: "x", label: "Trap", kind: "hazard", xp: 1 }],
    });
    const order = [
      "xp-vs-budget",
      "many-creatures",
      "powerful-creature",
      "stat-block-count",
      "cr-zero-crowd",
      "under-budget",
      "party-spread",
      "estimated-cr",
      "extra",
    ];
    const seen = r.drivers.map((d) => d.id);
    const positions = order.filter((id) => seen.includes(id)).map((id) => seen.indexOf(id));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(seen).toContain("many-creatures");
    expect(seen).toContain("cr-zero-crowd");
    expect(seen).toContain("party-spread");
  });
});

describe("text", () => {
  it("contains no em dash", () => {
    const r = rate({
      party: [{ level: 1 }, { level: 2 }, { level: 6 }],
      creatures: [
        mob("A", 9, 0),
        { name: "B", cr: 5 },
        { name: "C", cr: 3 },
        mob("D", 1),
        { name: "H", estimate: { cr: 1, reasoning: ["r"] } },
      ],
      extras: [{ id: "x", label: "Trap", kind: "hazard" }],
    });
    expect(r.drivers.length).toBeGreaterThan(5);
    expect(JSON.stringify(r.drivers)).not.toContain("\u2014");
  });

  it("buildDrivers is pure over a context", () => {
    const r = rate({ party: party(3, 4), creatures: [{ name: "Ogre", cr: 3 }] });
    const ctx = {
      party: r.party,
      creatures: r.creatures,
      extras: r.extras,
      creatureXp: r.creatureXp,
      extraXp: r.extraXp,
      totalXp: r.totalXp,
      band: r.band,
    };
    expect(buildDrivers(ctx)).toEqual(r.drivers);
  });
});
