import { describe, expect, it } from "vitest";
import {
  legendaryDamage,
  parseAction,
  planRounds,
} from "../../../src/core/encounters/estimate/damage";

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

const claw = {
  name: "Claw",
  desc: "Melee Weapon Attack: +6 to hit, reach 5 ft. Hit: 7 (1d8 + 3) slashing damage.",
};
const bite = {
  name: "Bite",
  desc: "Melee Weapon Attack: +4 to hit, reach 5 ft. Hit: 9 (2d6 + 2) piercing damage.",
};

describe("planRounds", () => {
  it("sums a named multiattack", () => {
    const plan = planRounds([
      { name: "Multiattack", desc: "The beast makes two Claw attacks and one Bite attack." },
      claw,
      bite,
    ]);
    expect(plan.rounds).toEqual([23, 23, 23]);
    expect(plan.dpr).toBe(23);
    expect(plan.attackDpr).toBe(23);
    expect(plan.saveDpr).toBe(0);
    expect(plan.assumptions).toEqual([]);
    expect(plan.toHit).toBeCloseTo((6 * 14 + 4 * 9) / 23, 5);
  });

  it("reads word and digit counts and plural weapon names", () => {
    const plan = planRounds([
      {
        name: "Multiattack",
        desc: "The beast makes 3 attacks: one with its bite and two with its claws.",
      },
      claw,
      bite,
    ]);
    expect(plan.dpr).toBe(23);
  });

  it("uses the strongest attack for an unnamed count and says so", () => {
    const plan = planRounds([
      { name: "Multiattack", desc: "The beast makes three attacks." },
      claw,
      bite,
    ]);
    expect(plan.dpr).toBe(27);
    expect(plan.assumptions.length).toBeGreaterThan(0);
  });

  it("skips a named attack the list lacks and says so", () => {
    const plan = planRounds([
      { name: "Multiattack", desc: "The beast makes one Gore attack and one Bite attack." },
      bite,
    ]);
    expect(plan.dpr).toBe(9);
    expect(plan.assumptions.some((a) => a.includes("Gore"))).toBe(true);
  });

  it("falls back to the best single attack with no multiattack", () => {
    const plan = planRounds([claw, bite]);
    expect(plan.dpr).toBe(9);
    expect(plan.toHit).toBe(4);
  });

  it("models a recharge action", () => {
    const rend = {
      name: "Rend",
      desc: "Melee Attack Roll: +14, reach 10 ft. Hit: 18 Slashing damage.",
    };
    const breath = {
      name: "Fire Breath (Recharge 5\u20136)",
      desc: "Dexterity Saving Throw: DC 21, each creature in a 60-foot Cone. Failure: 59 (17d6) Fire damage. Success: Half damage.",
    };
    const plan = planRounds([
      { name: "Multiattack", desc: "The dragon makes three Rend attacks." },
      rend,
      breath,
    ]);
    expect(plan.rounds[0]).toBe(59);
    expect(plan.rounds[1]).toBeCloseTo(55.67, 2);
    expect(plan.rounds[2]).toBeCloseTo(55.67, 2);
    expect(plan.dpr).toBeCloseTo(56.78, 2);
    expect(plan.dc).toBeGreaterThan(20);
    expect(plan.saveDpr).toBeGreaterThan(0);
  });

  it("uses a limited action in round 1 only when it beats the multiattack", () => {
    const nova = {
      name: "Nova (1/Day)",
      desc: "Dexterity Saving Throw: DC 15, each creature in a 20-foot Sphere. Failure: 40 Fire damage.",
    };
    const plan = planRounds([claw, nova]);
    expect(plan.rounds).toEqual([40, 7, 7]);
  });

  it("returns zero and an assumption with nothing readable, never throwing", () => {
    const plan = planRounds([{ name: "Multiattack", desc: "..." }]);
    expect(plan.dpr).toBe(0);
    expect(plan.assumptions.length).toBeGreaterThan(0);
    expect(() => planRounds(undefined as never)).not.toThrow();
  });
});

describe("legendaryDamage", () => {
  const tail = {
    name: "Tail Attack",
    desc: "Melee Attack Roll: +8, reach 10 ft. Hit: 10 Bludgeoning damage.",
  };
  const wing = {
    name: "Wing Attack (Costs 2 Actions)",
    desc: "Dexterity Saving Throw: DC 15, each creature in a 10-foot Emanation. Failure: 25 Bludgeoning damage.",
  };
  const header = {
    name: "",
    desc: "Legendary Action Uses: 3. Immediately after another creature's turn, the dragon can expend a use.",
  };

  it("picks the best set within the uses", () => {
    const r = legendaryDamage([header, tail, wing], []);
    expect(r.uses).toBe(3);
    // Wing (2 uses, 25) + Tail (1 use, 10) = 35 beats Tail three times (30).
    expect(r.perRound).toBe(35);
    expect(r.chosen).toEqual(expect.arrayContaining(["Tail Attack", "Wing Attack"]));
    expect(r.assumptions).toEqual([]);
  });

  it("does not take a worse pair over a better single when costs clash", () => {
    const r = legendaryDamage([{ name: "", desc: "Legendary Action Uses: 2." }, tail, wing], []);
    // Wing alone is 25; Tail twice is 20.
    expect(r.perRound).toBe(25);
  });

  it("defaults to 3 uses with an assumption", () => {
    const r = legendaryDamage([tail], []);
    expect(r.uses).toBe(3);
    expect(r.assumptions.length).toBeGreaterThan(0);
  });

  it("reads the can-take wording", () => {
    const r = legendaryDamage(
      [{ name: "", desc: "The lich can take 2 legendary actions." }, tail],
      [],
    );
    expect(r.uses).toBe(2);
  });

  it("resolves 'makes one X attack' to the named action", () => {
    const rend = {
      name: "Rend",
      desc: "Melee Attack Roll: +14, reach 10 ft. Hit: 18 Slashing damage.",
    };
    const r = legendaryDamage(
      [header, { name: "Rend Attack", desc: "The dragon makes one Rend attack." }],
      [rend],
    );
    // Three uses, each a Rend attack of 18.
    expect(r.perRound).toBe(54);
    const u = legendaryDamage([header, { name: "Claw", desc: "The dragon uses Rend." }], [rend]);
    expect(u.perRound).toBe(54);
  });

  it("never throws", () => {
    expect(legendaryDamage(undefined as never, undefined as never).perRound).toBe(0);
  });
});

describe("planRounds on real extracted shapes", () => {
  it("rejoins an entry split before its damage type", () => {
    const plan = planRounds([
      { name: "Bite", desc: "Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2)" },
      {
        name: "Piercing damage",
        desc: "If the target is Medium or smaller, it has the Prone condition.",
      },
    ]);
    expect(plan.dpr).toBe(5);
  });

  it("adds 'other' attacks to a named one", () => {
    const plan = planRounds([
      {
        name: "Multiattack",
        desc: "The beast makes one Bite attack and three other attacks, using Claw or Tail in any combination.",
      },
      { name: "Bite", desc: "Melee Attack Roll: +9, reach 5 ft. Hit: 30 Piercing damage." },
      { name: "Claw", desc: "Melee Attack Roll: +9, reach 5 ft. Hit: 20 Slashing damage." },
    ]);
    expect(plan.dpr).toBe(30 + 3 * 30);
    expect(plan.assumptions.some((a) => a.includes("other"))).toBe(false);
  });

  it("reads 'uses Bite' as one use of a save action", () => {
    const plan = planRounds([
      { name: "Multiattack", desc: "The vampire makes two Claw attacks and uses Bite." },
      { name: "Claw", desc: "Melee Attack Roll: +6, reach 5 ft. Hit: 8 Slashing damage." },
      {
        name: "Bite",
        desc: "Constitution Saving Throw: DC 14, one creature. Failure: 15 Necrotic damage.",
      },
    ]);
    expect(plan.dpr).toBe(31);
    expect(plan.dc).toBe(14);
  });
});

describe("legendary uses in the lair", () => {
  const intro = {
    name: "",
    desc: "Legendary Action Uses: 3 (4 in Lair). Immediately after another creature's turn, the dragon can take one of the following actions.",
  };
  const legendary = [
    intro,
    {
      name: "Tail",
      desc: "Melee Attack Roll: +5, reach 10 ft. Hit: 10 (2d6 + 3) Bludgeoning damage.",
    },
    {
      name: "Wing (Costs 2 Actions)",
      desc: "Melee Attack Roll: +5, reach 10 ft. Hit: 14 (2d8 + 5) Bludgeoning damage.",
    },
  ];
  it("reads the lair count and values an override", () => {
    const base = legendaryDamage(legendary, []);
    expect(base.uses).toBe(3);
    expect(base.lairUses).toBe(4);
    expect(base.perRound).toBe(30); // Tail three times; Wing (14 for 2 uses) is worse per use
    // 4 uses: Tail four times.
    expect(legendaryDamage(legendary, [], 4).perRound).toBe(40);
    // 1 use: only Tail fits.
    expect(legendaryDamage(legendary, [], 1).perRound).toBe(10);
  });
});

describe("legendary actions that cannot be repeated", () => {
  it("are taken once each", () => {
    const l = [
      { name: "", desc: "Legendary Action Uses: 3." },
      {
        name: "Rays",
        desc: "Ranged Attack Roll: +5, range 60 ft. Hit: 10 (3d6) Fire damage. The dragon can't take this action again until the start of its next turn.",
      },
      {
        name: "Bite",
        desc: "Melee Attack Roll: +5, reach 5 ft. Hit: 6 (1d8 + 2) Piercing damage.",
      },
    ];
    // Rays once (10), then Bite twice (12): 22. Rays three times would be 30.
    expect(legendaryDamage(l, []).perRound).toBe(22);
  });
});

describe("multiattack that names more attacks than the stat block lists", () => {
  it("counts what it can and says what is missing", () => {
    const plan = planRounds([
      {
        name: "Multiattack",
        desc: "The beetle makes two attacks, one with its bite and one with its stomp.",
      },
      {
        name: "Bite",
        desc: "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 3) piercing damage.",
      },
    ]);
    expect(plan.dpr).toBe(9);
    expect(plan.assumptions.join(" ")).toMatch(/two attacks.*only 1/i);
  });

  it("says nothing when every named attack is found", () => {
    const plan = planRounds([
      { name: "Multiattack", desc: "The ogre makes two Slam attacks." },
      {
        name: "Slam",
        desc: "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 9 bludgeoning damage.",
      },
    ]);
    expect(plan.dpr).toBe(18);
    expect(plan.assumptions).toEqual([]);
  });
});

describe("legendary actions with an odd cost", () => {
  const slam = (name: string) => ({
    name,
    desc: "Melee Weapon Attack: +5 to hit, reach 5 ft. Hit: 10 bludgeoning damage.",
  });
  it("treats a cost of 0 as 1 and does not recurse forever", () => {
    const r = legendaryDamage(
      [{ name: "", desc: "Legendary Action Uses: 3." }, slam("Slam (Costs 0 Actions)")],
      [],
    );
    expect(r.perRound).toBe(30);
  });
  it("treats a huge cost as unaffordable", () => {
    const r = legendaryDamage(
      [{ name: "", desc: "Legendary Action Uses: 3." }, slam("Slam (Costs 99 Actions)")],
      [],
    );
    expect(r.perRound).toBe(0);
  });
});
