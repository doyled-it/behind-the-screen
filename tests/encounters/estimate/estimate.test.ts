import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseNote } from "../../../src/core/frontmatter";
import { buildNoteIndex } from "../../../src/core/note-index";
import { rateEncounter } from "../../../src/core/encounters/rate";
import { creatureWithEstimate, estimateHomebrewCr } from "../../../src/core/encounters/estimate";
import { CR_LADDER, hit, invert, valueAt } from "../../../src/core/encounters/estimate/curves";
import { TABLES } from "../../../src/core/encounters/estimate/tables";
import { InMemoryVault } from "../../helpers/in-memory-vault";

const fixture = (name: string): Record<string, unknown> => {
  const text = readFileSync(`fixtures/interop/fantasy-statblocks/valid/${name}`, "utf8");
  return parseNote(text).frontmatter ?? {};
};

describe("estimateHomebrewCr on the interop fixtures", () => {
  it("estimates the full beetle and explains each number", () => {
    const e = estimateHomebrewCr(fixture("creature-full.md"));
    expect(e.cr).toBeDefined();
    expect(CR_LADDER).toContain(e.cr);
    const ids = e.reasoning.map((i) => i.id);
    expect(ids).toEqual(
      expect.arrayContaining(["defense-hp", "defense-ac", "offense-dpr", "offense-accuracy"]),
    );
    // The beetle's Multiattack names a stomp with no damage entry: said, not hidden.
    expect(e.assumptions.join(" ")).toMatch(/two attacks but only 1/i);
    expect(e.estimate?.reasoning[0]).toMatch(/^Estimated, not published: CR /);
  });

  it("gives the minimal creature no CR and says why, without throwing", () => {
    const e = estimateHomebrewCr(fixture("creature-minimal.md"));
    expect(e.cr).toBeUndefined();
    expect(e.estimate).toBeUndefined();
    expect(e.assumptions.join(" ")).toMatch(/hit points/);
  });
});

describe("hand-checked arithmetic against the fitted tables", () => {
  it("a creature with typical defenses and one typical attack lands near its CR", () => {
    // A CR 5 creature by the tables: its HP, AC, attack bonus and damage per round.
    const i = CR_LADDER.indexOf(5);
    const hp = TABLES.hp[i]!;
    const ac = TABLES.ac[i]!;
    const bonus = Math.round(TABLES.toHit[i]!);
    const damage = Math.round(TABLES.dpr[i]!);
    const e = estimateHomebrewCr({
      hp: Math.round(hp),
      ac: Math.round(ac),
      actions: [
        {
          name: "Slam",
          desc: `Melee Weapon Attack: +${bonus} to hit, reach 5 ft., one target. Hit: ${damage} bludgeoning damage.`,
        },
      ],
    });
    expect(e.defensiveCr).toBeGreaterThan(4.5);
    expect(e.defensiveCr).toBeLessThan(5.5);
    expect(e.offensiveCr).toBeGreaterThan(4.5);
    expect(e.offensiveCr).toBeLessThan(5.5);
    expect(e.cr).toBe(5);
  });

  it("shows the effective hit points arithmetic in the reasoning", () => {
    const e = estimateHomebrewCr({
      hp: 100,
      ac: 15,
      damage_resistances: "fire",
      actions: [{ name: "Hit", desc: "Melee Weapon Attack: +5 to hit. Hit: 10 piercing damage." }],
    });
    const item = e.reasoning.find((i) => i.id === "defense-hp");
    // Fire is 0.0607 of the damage; resistance removes half: 1 / (1 - 0.03035) = 1.03.
    expect(item?.numbers["defenseFactor"]).toBeCloseTo(1.03, 2);
    expect(item?.numbers["effectiveHp"]).toBeCloseTo(103.1, 0);
    // The party hit chance in the AC item matches hit() of the CR the hit points imply.
    const ac = e.reasoning.find((i) => i.id === "defense-ac");
    const cr0 = item?.numbers["crFromHp"] as number;
    expect(ac?.numbers["partyHitChance"]).toBeCloseTo(hit(valueAt(TABLES.toHit, cr0), 15), 1);
  });
});

describe("malformed input", () => {
  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a string", "bite"],
    ["an array", []],
    ["wrong types", { hp: "lots", ac: {}, actions: 5, legendary_actions: "x", lair_actions: [1] }],
    ["zero hp", { hp: 0, ac: 0, actions: [] }],
    ["negative numbers", { hp: -5, ac: -2, actions: [{ name: "x", desc: "Hit: -5 damage" }] }],
  ])("%s does not throw and gives a result", (_label, input) => {
    expect(() => estimateHomebrewCr(input as never)).not.toThrow();
    const e = estimateHomebrewCr(input as never);
    expect(Array.isArray(e.reasoning)).toBe(true);
    expect(Array.isArray(e.assumptions)).toBe(true);
  });
});

describe("creatureWithEstimate and the encounter engine", () => {
  const note = (fm: string) => `---\n${fm}---\n# N\n`;
  const beetle =
    "statblock: true\nname: Beetle\nhp: 52\nac: 14\nactions:\n  - name: Bite\n    desc: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 3) piercing damage.'\n";

  it("attaches an estimate only when the note has no cr and no xp", async () => {
    const idx = await buildNoteIndex(
      new InMemoryVault({
        "a.md": note(beetle),
        "b.md": note(beetle + "cr: 3\n"),
        "c.md": note(beetle + "xp: 450\n"),
        "d.md": note(beetle + 'cr: ""\n'),
      }),
    );
    const [a, b, c, d] = idx.map((e) => creatureWithEstimate(e));
    expect(a?.estimate?.cr).toBeDefined();
    expect(b?.estimate).toBeUndefined();
    expect(c?.estimate).toBeUndefined();
    expect(d?.estimate).toBeDefined();
    expect(
      creatureWithEstimate({ path: "x.md", frontmatter: { name: "Not a creature" } }),
    ).toBeUndefined();
  });

  it("is used by rateEncounter and flagged in the estimated-cr driver", async () => {
    const idx = await buildNoteIndex(new InMemoryVault({ "a.md": note(beetle) }));
    const creature = creatureWithEstimate(idx[0]!)!;
    const r = rateEncounter({
      party: [{ level: 3 }, { level: 3 }, { level: 3 }, { level: 3 }],
      creatures: [creature],
    });
    expect(r.creatures[0]?.xpSource).toBe("estimate");
    expect(r.creatures[0]?.estimateReasoning?.[0]).toMatch(/^Estimated, not published/);
    const driver = r.drivers.find((d) => d.id === "estimated-cr");
    expect(driver?.reason).toMatch(/Estimated, not published/);
    expect(r.complete).toBe(true);
  });
});

describe("the shipped tables invert without jumps", () => {
  it.each(["hp", "dpr"] as const)(
    "%s: a small change in value moves the CR a small amount",
    (key) => {
      let prev = invert(TABLES[key], 1, true);
      // Up to the table's top value; above a flat top the answer is 30 by design.
      for (let v = 1.05; v < (TABLES[key][CR_LADDER.length - 1] ?? 0); v += 0.05) {
        const cr = invert(TABLES[key], v, true);
        expect(cr - prev).toBeGreaterThanOrEqual(0);
        expect(cr - prev).toBeLessThan(0.5);
        prev = cr;
      }
    },
  );
});

describe("hostile numbers", () => {
  const attack = {
    name: "Bite",
    desc: "Melee Weapon Attack: +5 to hit, reach 5 ft. Hit: 10 piercing damage.",
  };
  it("a legendary action with cost 0 or a huge number of uses finishes quickly", () => {
    const start = Date.now();
    const e = estimateHomebrewCr({
      hp: 100,
      ac: 15,
      actions: [attack],
      legendary_actions: [
        { name: "", desc: "Legendary Action Uses: 99999." },
        { ...attack, name: "Slam (Costs 0 Actions)" },
        ...Array.from({ length: 8 }, (_, i) => ({
          ...attack,
          name: `Hit ${i} (Costs ${(i % 3) + 1} Actions)`,
        })),
      ],
    });
    expect(e.cr).toBeDefined();
    expect(e.assumptions.join(" ")).toMatch(/counted 20/);
    expect(Date.now() - start).toBeLessThan(1000);
  });
  it("hit points too large to hold are rated at the top, not at zero", () => {
    const e = estimateHomebrewCr({ hp: 1e308, ac: 1e308, actions: [attack] });
    expect(e.defensiveCr).toBe(30);
  });
});
