import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { findCampaigns } from "../../src/core/campaigns";
import { creatureCatalog } from "../../src/core/encounter-builder/catalog";
import {
  blockCreatures,
  buildEncounterChangeSet,
  noteBody,
  noteKeys,
} from "../../src/core/encounter-builder/output";
import { readBuild } from "../../src/core/encounter-builder/read";
import { emptyState, partyPicks } from "../../src/core/encounter-builder/state";
import { partyFromIndex } from "../../src/core/encounters";
import { applyChangeSet, type ChangeSet } from "../../src/core/edit/changes";
import { parseNote } from "../../src/core/frontmatter";
import { buildNoteIndex } from "../../src/core/note-index";
import { buildContext } from "../../src/core/post-session/context";
import { validateNote } from "../../src/core/validator";
import { InMemoryWritableVault } from "../helpers/in-memory-writable-vault";
import { NodeFsVault } from "../helpers/node-fs-vault";
import { build, catalog } from "./helpers";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const DIR = "campaigns/salt-road";
const S2 = `${DIR}/sessions/Session 2.md`;

const full = build({
  name: "Bridge fight",
  notes: "They hold the bridge.",
  monsters: [
    { name: "Captain", count: 1 },
    { name: "Bandit", count: 4, hp: 14 },
    { name: "Homebrew", count: 1 },
  ],
  conditions: [
    { name: "Rotten planks", text: "The bridge may\ngive way.", favours: "monsters", xp: 200 },
    { name: "Fog", favours: "both" },
  ],
});
// Creature XP: Captain 450 + 4 x Bandit 25 + Homebrew (estimated CR 1) 200 = 750.
// Plus the DM's hazard number 200 = 950, past Moderate (900): High. bts-xp is the creatures only.

describe("noteKeys", () => {
  it("writes difficulty, creature xp and party level for a complete read", () => {
    expect(noteKeys(readBuild(full, catalog))).toEqual({
      difficulty: "high",
      xp: 750,
      partyLevel: 3,
    });
  });

  it("omits difficulty and xp when a creature's XP is unknown", () => {
    const s = build({
      monsters: [
        { name: "Captain", count: 1 },
        { name: "Mystery", count: 1 },
      ],
    });
    const keys = noteKeys(readBuild(s, catalog));
    expect(keys.difficulty).toBeUndefined();
    expect(keys.xp).toBeUndefined();
    expect(keys.partyLevel).toBe(3);
  });

  it("omits everything with no party", () => {
    const s = { ...emptyState([], null), monsters: [{ name: "Captain", count: 1 }] };
    expect(noteKeys(readBuild(s, catalog))).toEqual({});
  });
});

describe("blockCreatures", () => {
  it("writes per-creature xp, and hp only when the DM changed it", () => {
    expect(blockCreatures(readBuild(full, catalog))).toEqual([
      { name: "Captain", count: 1, xp: 450 },
      { name: "Bandit", count: 4, xp: 25, hp: 14 },
      { name: "Homebrew", count: 1, xp: 200 },
    ]);
  });

  it("leaves xp off a creature whose XP is unknown", () => {
    const read = readBuild(build({ monsters: [{ name: "Mystery", count: 3 }] }), catalog);
    expect(blockCreatures(read)).toEqual([{ name: "Mystery", count: 3 }]);
  });
});

describe("noteBody", () => {
  it("writes the notes and only the sections that apply", () => {
    const body = noteBody(full, readBuild(full, catalog));
    expect(body.startsWith("They hold the bridge.")).toBe(true);
    expect(body).toContain("## Estimated challenge\n- Homebrew: estimated CR 1, not published.");
    expect(body).toContain("## Terrain and hazards");
    expect(body).toContain(
      "- Rotten planks (favours the monsters): The bridge may give way. Your number: 200 XP.",
    );
    expect(body).toContain("- Fog (favours both sides)");
    expect(body).not.toContain("## Lair");
    expect(body).not.toMatch(/\u2014/);
  });

  it("falls back to the name and has no sections when nothing applies", () => {
    const s = build({ name: "Plain", monsters: [{ name: "Captain", count: 1 }] });
    expect(noteBody(s, readBuild(s, catalog))).toBe("Plain.");
  });

  it("lists the lair", () => {
    const s = build({
      name: "Lair",
      monsters: [{ name: "Wyrm", count: 1, inLair: true, lairXp: 2300 }],
    });
    expect(noteBody(s, readBuild(s, catalog))).toContain(
      "## Lair\n- Wyrm fights in its lair, counted at 2300 XP each.",
    );
  });
});

async function salt(): Promise<InMemoryWritableVault> {
  const disk = new NodeFsVault(`${repoRoot}template-vault`);
  const files: Record<string, string> = {};
  for (const p of await disk.listFiles()) files[p] = await disk.read(p);
  return new InMemoryWritableVault(files);
}

async function plan(
  vault: InMemoryWritableVault,
  session: string | null,
): Promise<{
  set: ChangeSet;
  fm: Record<string, unknown>;
  text: string;
}> {
  const index = await buildNoteIndex(vault);
  const campaigns = findCampaigns(index);
  const campaign = campaigns[0]!;
  const ctx = buildContext(index, campaign, campaigns);
  const cat = creatureCatalog(index, campaign, campaigns);
  // Two level 3 characters: Low 300, Moderate 450, High 800.
  const party = partyPicks(partyFromIndex(index, { campaign, campaigns }));
  const state = {
    ...emptyState(party, session),
    name: "Ford ambush",
    monsters: [
      { name: "Captain Bram Dowd", count: 1 }, // CR 3 = 700
      { name: "Road Bandit", count: 4 }, // CR 1/8 = 25 each = 100
    ],
  };
  // 700 + 100 = 800, which is the High budget exactly: High.
  const set = await buildEncounterChangeSet(vault, ctx, state, cat, ["Check the tracker."]);
  const created = set.changes.find((c) => c.kind === "create");
  const text = created?.after ?? "";
  return { set, fm: parseNote(text).frontmatter ?? {}, text };
}

describe("buildEncounterChangeSet", () => {
  it("writes a valid encounter note that parses, with a block Initiative Tracker reads", async () => {
    const { set, fm, text } = await plan(await salt(), S2);
    const created = set.changes.find((c) => c.kind === "create");
    expect(created?.path).toBe(`${DIR}/encounters/Ford ambush.md`);
    expect(validateNote(created?.path ?? "", text).issues).toEqual([]);
    expect(fm).toMatchObject({
      "bts-type": "encounter",
      "bts-difficulty": "high",
      "bts-xp": 800,
      "bts-party-level": 3,
    });
    expect(set.label).toBe("Encounter: Ford ambush");
    const block = /```encounter\n([\s\S]*?)\n```/.exec(text)?.[1] ?? "";
    expect(parse(block)).toEqual({
      name: "Ford ambush",
      creatures: [
        { "1": { creature: "Captain Bram Dowd", xp: 700 } },
        { "4": { creature: "Road Bandit", xp: 25 } },
      ],
    });
  });

  it("links the session once, with bts-session on the note", async () => {
    const vault = await salt();
    const { set, fm } = await plan(vault, S2);
    expect(String(fm["bts-session"])).toContain("Session 2");
    const session = set.changes.find((c) => c.path === S2);
    const links = parseNote(session?.after ?? "").frontmatter?.["bts-encounters"];
    expect(links).toEqual(["[[Ford ambush]]"]);
    // Planning again from the same vault gives the same result.
    const again = await plan(vault, S2);
    expect(again.set.changes).toEqual(set.changes);
    // Applying, then reading the session: one link.
    await applyChangeSet(vault, set);
    const after = parseNote(await vault.read(S2)).frontmatter?.["bts-encounters"];
    expect(after).toEqual(["[[Ford ambush]]"]);
  });

  it("writes no bts-session and touches no session without one", async () => {
    const { set, fm } = await plan(await salt(), null);
    expect(fm["bts-session"]).toBeUndefined();
    expect(set.changes).toHaveLength(1);
  });

  it("numbers a name already taken and carries the notes", async () => {
    const vault = await salt();
    await vault.create(`${DIR}/encounters/Ford ambush.md`, "x");
    const { set } = await plan(vault, null);
    expect(set.changes[0]?.path).toBe(`${DIR}/encounters/Ford ambush 2.md`);
    expect(set.notes).toContain("Check the tracker.");
  });

  it("omits bts-xp and bts-difficulty for an incomplete build and still validates", async () => {
    const vault = await salt();
    const index = await buildNoteIndex(vault);
    const campaigns = findCampaigns(index);
    const ctx = buildContext(index, campaigns[0]!, campaigns);
    const state = {
      ...emptyState(partyPicks([{ name: "A", level: 3 }]), null),
      name: "Odd",
      monsters: [{ name: "Not a real creature", count: 2 }],
    };
    const set = await buildEncounterChangeSet(vault, ctx, state, []);
    const text = set.changes[0]?.after ?? "";
    expect(text).not.toContain("bts-xp");
    expect(text).not.toContain("bts-difficulty");
    expect(text).toContain("2: Not a real creature");
    expect(validateNote(set.changes[0]?.path ?? "", text).issues).toEqual([]);
    expect(set.notes.join(" ")).toMatch(/Not a real creature/);
  });
});
