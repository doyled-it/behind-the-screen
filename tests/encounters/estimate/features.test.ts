import { describe, expect, it } from "vitest";
import { readFeatures } from "../../../src/core/encounters/estimate/features";

const bite = {
  name: "Bite",
  desc: "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 3) piercing damage.",
};

describe("readFeatures", () => {
  it("reads hp, ac, defenses and actions from frontmatter", () => {
    const f = readFeatures({
      hp: 52,
      ac: "14 (natural armor)",
      damage_resistances: "fire; bludgeoning from nonmagical attacks",
      actions: [bite],
    });
    expect(f.hp).toBe(52);
    expect(f.ac).toBe(14);
    expect(f.defenses.resist).toContain("fire");
    expect(f.dpr).toBe(9);
    expect(f.toHit).toBe(5);
    expect(f.attackDpr).toBe(9);
    expect(f.saveDpr).toBe(0);
  });

  it("reads a numeric-string hp", () => {
    expect(readFeatures({ hp: "52" }).hp).toBe(52);
    expect(readFeatures({ hp: "52 (7d10 + 14)" }).hp).toBe(52);
  });

  it("an empty note has no hp, no dpr and says what is missing", () => {
    const f = readFeatures({ statblock: true, name: "Plain Rat" });
    expect(f.hp).toBeUndefined();
    expect(f.dpr).toBeUndefined();
    expect(f.ac).toBeUndefined();
    expect(f.assumptions.join(" ")).toMatch(/hit points/);
    expect(f.assumptions.join(" ")).toMatch(/actions/);
  });

  it("tolerates wrong types without throwing", () => {
    const f = readFeatures({
      hp: { a: 1 },
      ac: [],
      actions: "bite",
      legendary_actions: 5,
      lair_actions: [null, 3, { name: 1 }],
      damage_resistances: 4,
    });
    expect(f.hp).toBeUndefined();
    expect(f.dpr).toBeUndefined();
    expect(f.legendaryDpr).toBe(0);
    expect(() => readFeatures(undefined as never)).not.toThrow();
    expect(() => readFeatures(null as never)).not.toThrow();
  });

  it("reads legendary actions, with the lair's extra use", () => {
    const f = readFeatures({
      hp: 100,
      actions: [bite],
      legendary_actions: [
        { name: "", desc: "Legendary Action Uses: 3 (4 in Lair)." },
        {
          name: "Snap",
          desc: "Melee Weapon Attack: +5 to hit, reach 5 ft. Hit: 5 piercing damage.",
        },
      ],
    });
    // Snap can be taken again: 3 uses = 15, 4 uses = 20.
    expect(f.legendaryDpr).toBe(15);
    expect(f.legendaryLairDpr).toBe(20);
    expect(f.legendaryChosen).toEqual(["Snap", "Snap", "Snap"]);
  });

  it("takes the best single lair action", () => {
    const f = readFeatures({
      hp: 100,
      actions: [bite],
      lair_actions: [
        {
          name: "Tremor",
          desc: "Each creature on the ground within 60 feet must make a DC 15 Dexterity saving throw or take 7 (2d6) bludgeoning damage and fall prone.",
        },
        { name: "Fog", desc: "Fog fills the area." },
      ],
    });
    expect(f.lairDpr).toBe(7);
  });

  it("lists what it does not value", () => {
    const f = readFeatures({
      hp: 100,
      traits: [
        {
          name: "Legendary Resistance (3/Day)",
          desc: "If it fails a saving throw, it can choose to succeed instead.",
        },
        { name: "Spellcasting", desc: "The mage casts spells." },
        { name: "Regeneration", desc: "Regains 10 hit points at the start of its turn." },
      ],
      actions: [bite],
    });
    expect(f.notCounted.join(" ")).toMatch(/Legendary Resistance/);
    expect(f.notCounted.join(" ")).toMatch(/Spellcasting/);
    expect(f.notCounted.join(" ")).toMatch(/Regeneration/);
  });
});
