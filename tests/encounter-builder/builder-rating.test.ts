import { describe, expect, it } from "vitest";
import {
  metaOf,
  rateSpec,
  specOf,
  stateFromSpec,
} from "../../src/core/encounter-builder/builder-rating";
import { noteBody, noteKeys } from "../../src/core/encounter-builder/output";
import { readBuild } from "../../src/core/encounter-builder/read";
import { build, catalog, party } from "./helpers";

const state = build({
  name: "Bridge fight",
  notes: "They hold the bridge.",
  monsters: [
    { name: "Captain", count: 1 },
    { name: "Bandit", count: 4, hp: 14 },
    { name: "Homebrew", count: 1 },
    { name: "Wyrm", count: 1, inLair: true, lairXp: 2300 },
  ],
  conditions: [{ name: "Rotten planks", favours: "monsters", xp: 200 }],
});

describe("specOf and rateSpec", () => {
  it("carries name, notes, counts and the build meta", () => {
    const spec = specOf(state);
    expect(spec.name).toBe("Bridge fight");
    expect(spec.notes).toBe("They hold the bridge.");
    expect(spec.creatures).toEqual([
      { name: "Captain", count: 1 },
      { name: "Bandit", count: 4 },
      { name: "Homebrew", count: 1 },
      { name: "Wyrm", count: 1 },
    ]);
    expect(spec.build).toEqual(metaOf(state));
  });

  it("gives the same totals as readBuild", () => {
    // Captain 450 + 4 x 25 + Homebrew 200 + Wyrm in lair 2300 = 3050 creature XP.
    const read = readBuild(state, catalog);
    const rating = rateSpec(specOf(state), party, catalog);
    expect(read.rating.creatureXp).toBe(3050);
    expect(rating.xp).toBe(read.rating.creatureXp);
    expect(rating.difficulty).toBe(noteKeys(read).difficulty);
    expect(rating.partyLevel).toBe(3);
    expect(rating.body).toBe(noteBody(state, read));
    expect(rating.creatures).toEqual([
      { name: "Captain", count: 1, xp: 450 },
      { name: "Bandit", count: 4, xp: 25, hp: 14 },
      { name: "Homebrew", count: 1, xp: 200 },
      { name: "Wyrm", count: 1, xp: 2300 },
    ]);
  });

  it("says each estimated creature is not published", () => {
    const rating = rateSpec(specOf(state), party, catalog);
    expect(rating.warnings.filter((w) => /Homebrew.*not published/.test(w))).toHaveLength(1);
  });
});

describe("stateFromSpec", () => {
  it("restores party, hazards and per-line settings from the build meta", () => {
    const back = stateFromSpec(specOf(state), party);
    expect(back.party).toEqual(party);
    expect(back.conditions).toEqual(state.conditions);
    expect(back.monsters).toEqual(state.monsters);
  });

  it("takes names and counts from the creatures, so an edited count counts", () => {
    const spec = specOf(state);
    spec.creatures = [{ name: "bandit", count: 6 }];
    const back = stateFromSpec(spec, party);
    expect(back.monsters).toEqual([{ name: "bandit", count: 6, hp: 14 }]);
  });

  it("ignores a build that is not usable", () => {
    for (const bad of [undefined, null, 5, "x", [], { party: 3 }, { party: [{}], monsters: 1 }]) {
      const spec = { name: "N", creatures: [{ name: "Captain", count: 2 }], build: bad };
      const back = stateFromSpec(spec, party);
      expect(back.party).toEqual(party);
      expect(back.monsters).toEqual([{ name: "Captain", count: 2 }]);
      expect(back.conditions).toEqual([]);
    }
  });

  it("rates a hand-typed spec with no party and says it cannot rate", () => {
    const r = rateSpec({ name: "N", creatures: [{ name: "Captain", count: 1 }] }, [], catalog);
    expect(r.difficulty).toBeUndefined();
    expect(r.xp).toBeUndefined();
    expect(r.warnings.join(" ")).toMatch(/no party/i);
  });

  it("keeps a large count from a hand-typed spec as typed", () => {
    const back = stateFromSpec({ name: "N", creatures: [{ name: "Bandit", count: 120 }] }, party);
    expect(back.monsters[0]?.count).toBe(120);
  });
});
