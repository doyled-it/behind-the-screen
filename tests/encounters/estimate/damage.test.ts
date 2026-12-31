import { describe, expect, it } from "vitest";
import { parseAction } from "../../../src/core/encounters/estimate/damage";

describe("parseAction", () => {
  it("reads a 2014 melee attack", () => {
    const a = parseAction({
      name: "Bite",
      desc: "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 3) piercing damage.",
    });
    expect(a).toMatchObject({ kind: "attack", toHit: 5, damage: 9, types: ["piercing"] });
    expect(a.usage).toEqual({ kind: "at-will" });
  });

  it("reads a 2024 attack with two damage parts", () => {
    const a = parseAction({
      name: "Rend",
      desc: "Melee Attack Roll: +14, reach 10 ft. Hit: 13 (1d10 + 8) Slashing damage plus 5 (2d4) Fire damage.",
    });
    expect(a).toMatchObject({ kind: "attack", toHit: 14, damage: 18, types: ["slashing", "fire"] });
  });

  it("reads a 2024 area save", () => {
    const a = parseAction({
      name: "Fire Breath",
      desc: "Dexterity Saving Throw: DC 21, each creature in a 60-foot Cone. Failure: 59 (17d6) Fire damage. Success: Half damage.",
    });
    expect(a).toMatchObject({ kind: "save", dc: 21, damage: 59, area: true, types: ["fire"] });
  });

  it("reads a 2014 area save", () => {
    const a = parseAction({
      name: "Fire Breath",
      desc: "Each creature in a 60-foot cone must make a DC 21 Dexterity saving throw, taking 59 (17d6) fire damage on a failed save, or half as much damage on a successful one.",
    });
    expect(a).toMatchObject({ kind: "save", dc: 21, damage: 59, area: true });
  });

  it("reads damage written without dice", () => {
    const a = parseAction({
      name: "Sting",
      desc: "Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 1 piercing damage.",
    });
    expect(a.damage).toBe(1);
  });

  it("ignores conditional riders", () => {
    const a = parseAction({
      name: "Stab",
      desc: "Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Piercing damage plus 2 (1d4) Poison damage if the attack roll had Advantage.",
    });
    expect(a.damage).toBe(7);
    const b = parseAction({
      name: "Claw",
      desc: "Melee Weapon Attack: +5 to hit, reach 5 ft. Hit: 5 (1d6 + 2) slashing damage. If the target is a creature, it takes 3 (1d6) fire damage.",
    });
    expect(b.damage).toBe(5);
  });

  it("does not read spellcasting as an attack or save", () => {
    const a = parseAction({
      name: "Spellcasting",
      desc: "The mage casts spells using Intelligence (spell save DC 14, +6 to hit with spell attacks): At Will: Mage Hand",
    });
    expect(a).toMatchObject({ kind: "other", damage: 0 });
  });

  it("reads usage from the name", () => {
    const u = (name: string) => parseAction({ name, desc: "" }).usage;
    expect(u("Fire Breath (Recharge 5-6)")).toEqual({ kind: "recharge", min: 5 });
    expect(u("Fire Breath (Recharge 5\u20136)")).toEqual({ kind: "recharge", min: 5 });
    expect(u("Roar (Recharge 6)")).toEqual({ kind: "recharge", min: 6 });
    expect(u("Nova (1/Day)")).toEqual({ kind: "limited", perDay: 1 });
    expect(u("Nova (3/Day)")).toEqual({ kind: "limited", perDay: 3 });
    expect(u("Nova (2/Short Rest)")).toEqual({ kind: "limited", perDay: 2 });
    expect(u("Bite")).toEqual({ kind: "at-will" });
  });

  it("reads legendary cost and never throws", () => {
    expect(parseAction({ name: "Wing Attack (Costs 2 Actions)", desc: "" }).cost).toBe(2);
    expect(parseAction({ name: "Wing (Costs 2 Legendary Actions)", desc: "" }).cost).toBe(2);
    expect(() => parseAction({ name: undefined, desc: 5 } as never)).not.toThrow();
  });
});
