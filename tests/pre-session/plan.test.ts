import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { findCampaigns } from "../../src/core/campaigns";
import { readSection } from "../../src/core/edit/callout";
import { applyChangeSet, type ChangeSet } from "../../src/core/edit/changes";
import { parseNote } from "../../src/core/frontmatter";
import { buildNoteIndex } from "../../src/core/note-index";
import { buildContext } from "../../src/core/post-session/context";
import { emptyPrepDraft, type PrepDraft } from "../../src/core/pre-session/draft";
import {
  manualEncounterBuilder,
  type EncounterBuilder,
} from "../../src/core/pre-session/encounter-builder";
import { buildPrepChangeSet } from "../../src/core/pre-session/plan";
import { validateNote } from "../../src/core/validator";
import { InMemoryWritableVault } from "../helpers/in-memory-writable-vault";
import { NodeFsVault } from "../helpers/node-fs-vault";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const DIR = "campaigns/salt-road";
const S1 = `${DIR}/sessions/Session 1.md`;
const S2 = `${DIR}/sessions/Session 2.md`;
const S3 = `${DIR}/sessions/Session 3.md`;

async function files(root: string): Promise<Record<string, string>> {
  const disk = new NodeFsVault(`${repoRoot}${root}`);
  const out: Record<string, string> = {};
  for (const p of await disk.listFiles()) out[p] = await disk.read(p);
  return out;
}

async function salt(extra: Record<string, string> = {}): Promise<InMemoryWritableVault> {
  return new InMemoryWritableVault({ ...(await files("template-vault")), ...extra });
}

async function templateSession(): Promise<string> {
  const t = (await files("template-vault"))["_templates/session.md"] ?? "";
  return t.replace("<Campaign name>", "The Salt Road").replace(/<number>/g, "3");
}

async function plan(
  vault: InMemoryWritableVault,
  draft: PrepDraft,
  builder?: EncounterBuilder,
): Promise<ChangeSet> {
  const index = await buildNoteIndex(vault);
  const campaigns = findCampaigns(index);
  const ctx = buildContext(index, campaigns[0]!, campaigns);
  return buildPrepChangeSet(vault, ctx, draft, builder ? { builder } : undefined);
}

const after = (set: ChangeSet, path: string) => set.changes.find((c) => c.path === path)?.after;

describe("buildPrepChangeSet sessions", () => {
  it("returns no changes for an empty draft", async () => {
    const set = await plan(await salt(), emptyPrepDraft(S2));
    expect(set.changes).toEqual([]);
    expect(set.label).toBe("Pre-session: Session 2");
  });

  it("replaces the template strong start and scene placeholders", async () => {
    const vault = await salt({ [S3]: await templateSession() });
    const set = await plan(vault, {
      sessionPath: S3,
      strongStart: { text: "Open on the broken bridge." },
      scenes: { add: ["- Cross the bridge", "Meet the guard"] },
    });
    const text = after(set, S3) ?? "";
    expect(readSection(text, "Strong start")).toEqual(["Open on the broken bridge."]);
    expect(readSection(text, "Scenes")).toEqual(["- Cross the bridge", "- Meet the guard"]);
    expect(text).not.toContain("<The first scene");
    expect(text).not.toContain("<Scene or beat.>");
  });

  it("inserts a missing Strong start before Scenes", async () => {
    const s2 = (await files("template-vault"))["campaigns/salt-road/sessions/Session 2.md"] ?? "";
    const trimmed = s2.replace(/> ## Strong start\n>\n> .*\n>\n/, "");
    const vault = await salt({ [S2]: trimmed });
    const set = await plan(vault, { sessionPath: S2, strongStart: { text: "Start here." } });
    const text = after(set, S2) ?? "";
    expect(text.indexOf("## Strong start")).toBeLessThan(text.indexOf("## Scenes"));
    expect(readSection(text, "Strong start")).toEqual(["Start here."]);
  });

  it("adds a foldable callout when the note has none", async () => {
    const vault = await salt({
      [S3]: '---\nbts-type: session\nbts-campaign: "[[The Salt Road]]"\nbts-session: 3\nbts-status: planned\n---\n\n# Session 3\n',
    });
    const set = await plan(vault, { sessionPath: S3, scenes: { add: ["A beat"] } });
    const text = after(set, S3) ?? "";
    expect(text).toContain("> [!bts-gm]- GM notes");
    expect(readSection(text, "Scenes")).toEqual(["- A beat"]);
  });

  it("keeps CRLF line endings", async () => {
    const s2 = (await files("template-vault"))["campaigns/salt-road/sessions/Session 2.md"] ?? "";
    const vault = await salt({ [S2]: s2.replace(/\n/g, "\r\n") });
    const set = await plan(vault, {
      sessionPath: S2,
      scenes: { add: ["New beat"] },
      threads: { inPlay: [`${DIR}/threads/Toll Dispute.md`] },
    });
    const text = after(set, S2) ?? "";
    expect(text).toContain("New beat");
    expect(/(?<!\r)\n/.test(text)).toBe(false);
  });

  it("adds new secrets with generated ids and replaces the template placeholder", async () => {
    const vault = await salt({ [S3]: await templateSession() });
    const set = await plan(vault, { sessionPath: S3, secrets: { add: ["The bridge is hollow."] } });
    const text = after(set, S3) ?? "";
    expect(text).toMatch(/> - \[ \] The bridge is hollow\. \^s-[0-9a-f]{6}/);
    expect(text).not.toContain("<A secret");
  });

  it("sets prepped for a planned session and leaves a played one alone", async () => {
    const planned = await salt({ [S3]: await templateSession() });
    const a = await plan(planned, { sessionPath: S3, scenes: { add: ["x"] } });
    expect(parseNote(after(a, S3) ?? "").frontmatter?.["bts-status"]).toBe("prepped");

    const b = await plan(await salt(), { sessionPath: S1, scenes: { add: ["x"] } });
    expect(parseNote(after(b, S1) ?? "").frontmatter?.["bts-status"]).toBe("played");
  });

  it("lists only completed step ids in bts-steps-done", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      scenes: { add: ["x"] },
      secrets: { add: ["y"] },
    });
    expect(parseNote(after(set, S2) ?? "").frontmatter?.["bts-steps-done"]).toEqual([
      "pre-scenes",
      "pre-secrets",
    ]);
  });

  it("creates the session when the path is null", async () => {
    const set = await plan(await salt(), {
      sessionPath: null,
      scenes: { add: ["First beat"] },
    });
    const created = set.changes.find((c) => c.kind === "create");
    expect(created?.path).toBe(S3);
    const fm = parseNote(created?.after ?? "").frontmatter ?? {};
    expect(fm["bts-session"]).toBe(3);
    expect(fm["bts-status"]).toBe("prepped");
    expect(fm["fc-date"]).toBe("1203-04-14");
    expect(readSection(created?.after ?? "", "Scenes")).toEqual(["- First beat"]);
  });

  it("uses createSessionNumber for a new session", async () => {
    const set = await plan(await salt(), {
      sessionPath: null,
      createSessionNumber: 5,
      scenes: { add: ["x"] },
    });
    expect(set.changes.find((c) => c.kind === "create")?.path).toBe(`${DIR}/sessions/Session 5.md`);
  });
});

describe("buildPrepChangeSet notes", () => {
  it("links existing NPCs, places and threads and creates new notes", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      threads: { inPlay: [`${DIR}/threads/Toll Dispute.md`] },
      npcs: {
        appear: [`${DIR}/npcs/Hedda Crane.md`, `${DIR}/npcs/Maro Pell.md`],
        added: [{ name: "Old Wick", role: "ferryman" }],
      },
      places: { appear: [`${DIR}/locations/Ford Town.md`], added: [{ name: "Reed Hut" }] },
    });
    const fm = parseNote(after(set, S2) ?? "").frontmatter ?? {};
    expect(fm["bts-threads"]).toContain("[[Toll Dispute]]");
    expect(fm["bts-npcs"]).toEqual(expect.arrayContaining(["[[Maro Pell]]", "[[Old Wick]]"]));
    expect(fm["bts-locations"]).toEqual(expect.arrayContaining(["[[Ford Town]]", "[[Reed Hut]]"]));
    const npc = set.changes.find((c) => c.path.endsWith("npcs/Old Wick.md"));
    expect(npc?.kind).toBe("create");
    expect(parseNote(npc?.after ?? "").frontmatter).toMatchObject({
      "bts-type": "npc",
      "bts-campaign": "[[The Salt Road]]",
      "bts-role": "ferryman",
    });
    const place = set.changes.find((c) => c.path.endsWith("locations/Reed Hut.md"));
    expect(parseNote(place?.after ?? "").frontmatter?.["bts-campaign"]).toBe("[[The Salt Road]]");
  });

  it("links the note that has the name in another case instead of creating it", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      npcs: { appear: [], added: [{ name: "maro pell" }] },
      encounters: { link: [], added: [{ name: "ambush at the ford", creatures: [] }] },
    });
    expect(set.changes.filter((c) => c.kind === "create")).toEqual([]);
    const fm = parseNote(after(set, S2) ?? "").frontmatter ?? {};
    expect(fm["bts-npcs"]).toContain("[[Maro Pell]]");
  });

  it("is idempotent: planning again after applying gives no changes", async () => {
    const vault = await salt();
    const draft: PrepDraft = {
      sessionPath: S2,
      strongStart: { text: "A new opening." },
      threads: { inPlay: [`${DIR}/threads/Toll Dispute.md`] },
      scenes: { add: ["Fresh beat"] },
      secrets: { add: ["A fresh secret"] },
      npcs: { appear: [`${DIR}/npcs/Hedda Crane.md`], added: [{ name: "Old Wick" }] },
      places: { appear: [], added: [{ name: "Reed Hut" }] },
      encounters: {
        link: [`${DIR}/encounters/Ambush at the Ford.md`],
        added: [{ name: "Reed Fight", creatures: [{ name: "Road Bandit", count: 2 }] }],
      },
    };
    const first = await plan(vault, draft);
    expect(first.changes.length).toBeGreaterThan(0);
    const res = await applyChangeSet(vault, first);
    expect(res.ok).toBe(true);
    const second = await plan(vault, draft);
    expect(second.changes).toEqual([]);
  });
});

describe("buildPrepChangeSet encounters", () => {
  const draft = (extra: Partial<NonNullable<PrepDraft["encounters"]>> = {}): PrepDraft => ({
    sessionPath: S2,
    encounters: { link: [], added: [], ...extra },
  });

  it("writes a block that parses and a note that validates", async () => {
    const set = await plan(
      await salt(),
      draft({
        added: [
          { name: "Ford Crossing", notes: "Rain.", creatures: [{ name: "Road Bandit", count: 4 }] },
        ],
      }),
    );
    const note = set.changes.find((c) => c.path === `${DIR}/encounters/Ford Crossing.md`);
    expect(note?.kind).toBe("create");
    const text = note?.after ?? "";
    expect(validateNote(note?.path ?? "", text).issues).toEqual([]);
    const block = /```encounter\n([\s\S]*?)\n```/.exec(text)?.[1] ?? "";
    expect(parse(block)).toEqual({ name: "Ford Crossing", creatures: [{ "4": "Road Bandit" }] });
    expect(parseNote(text).frontmatter?.["bts-session"]).toBe("[[Session 2]]");
    expect(parseNote(after(set, S2) ?? "").frontmatter?.["bts-encounters"]).toContain(
      "[[Ford Crossing]]",
    );
  });

  it("numbers a second new encounter that has the same name in one draft", async () => {
    const set = await plan(
      await salt(),
      draft({
        added: [
          { name: "Ambush", creatures: [{ name: "Dragon", count: 1 }] },
          { name: "ambush", creatures: [{ name: "Rat", count: 4 }] },
        ],
      }),
    );
    const created = set.changes.filter((c) => c.kind === "create").map((c) => c.path);
    expect(created).toHaveLength(2);
    expect(new Set(created).size).toBe(2);
    expect(after(set, created[1] ?? "")).toContain("Rat");
  });

  it("links an existing note and says what was left out", async () => {
    const set = await plan(
      await salt(),
      draft({
        added: [
          {
            name: "Ambush at the Ford",
            notes: "New notes.",
            creatures: [{ name: "Rat", count: 4 }],
          },
        ],
      }),
    );
    expect(set.changes.filter((c) => c.kind === "create")).toEqual([]);
    expect(set.notes).toContain(
      '"Ambush at the Ford" already exists, so it is linked and what you entered for it here is not written.',
    );
  });

  it("says nothing extra when the existing note had nothing entered", async () => {
    const set = await plan(
      await salt(),
      draft({ added: [{ name: "Ambush at the Ford", creatures: [] }] }),
    );
    expect(set.notes.filter((n) => n.includes("already exists"))).toEqual([]);
  });

  it("keeps a creature name with a comma and colon as one creature", async () => {
    const set = await plan(
      await salt(),
      draft({
        added: [{ name: "Boss Fight", creatures: [{ name: 'Goblin, Boss: "Skab"', count: 1 }] }],
      }),
    );
    const text = after(set, `${DIR}/encounters/Boss Fight.md`) ?? "";
    const block = /```encounter\n([\s\S]*?)\n```/.exec(text)?.[1] ?? "";
    const parsed = parse(block) as { creatures: unknown[] };
    expect(parsed.creatures).toHaveLength(1);
  });

  it("links an existing encounter by setting only bts-session", async () => {
    const path = `${DIR}/encounters/Ambush at the Ford.md`;
    const set = await plan(await salt(), draft({ link: [path] }));
    const change = set.changes.find((c) => c.path === path);
    expect(change?.kind).toBe("modify");
    const fm = parseNote(change?.after ?? "").frontmatter ?? {};
    expect(fm["bts-session"]).toBe("[[Session 2]]");
    expect(fm["bts-difficulty"]).toBe("high");
    expect(fm["bts-xp"]).toBe(800);
    expect((change?.after ?? "").split("\n").length).toBe(
      (change?.before ?? "").split("\n").length,
    );
  });

  it("writes the rating and surfaces warnings from a builder", async () => {
    const builder: EncounterBuilder = {
      ...manualEncounterBuilder,
      id: "fake",
      rate: () =>
        Promise.resolve({
          difficulty: "high",
          xp: 650,
          partyLevel: 3,
          warnings: ["Deadly for 2 PCs."],
        }),
    };
    const set = await plan(
      await salt(),
      draft({
        added: [{ name: "Rated", creatures: [{ name: "Road Bandit", count: 3 }] }],
      }),
      builder,
    );
    const fm = parseNote(after(set, `${DIR}/encounters/Rated.md`) ?? "").frontmatter ?? {};
    expect(fm).toMatchObject({ "bts-difficulty": "high", "bts-xp": 650, "bts-party-level": 3 });
    expect(set.notes).toContain("Deadly for 2 PCs.");
  });

  it("lets a difficulty the DM picked beat the rating's", async () => {
    const builder: EncounterBuilder = {
      ...manualEncounterBuilder,
      rate: () => Promise.resolve({ difficulty: "high", xp: 650, warnings: [] }),
    };
    const set = await plan(
      await salt(),
      draft({
        added: [
          { name: "Picked", difficulty: "low", creatures: [{ name: "Road Bandit", count: 3 }] },
        ],
      }),
      builder,
    );
    const fm = parseNote(after(set, `${DIR}/encounters/Picked.md`) ?? "").frontmatter ?? {};
    expect(fm).toMatchObject({ "bts-difficulty": "low", "bts-xp": 650 });
  });

  it("writes the rating's creatures and body, and passes build to rate", async () => {
    const seen: unknown[] = [];
    const builder: EncounterBuilder = {
      ...manualEncounterBuilder,
      rate: (spec) => {
        seen.push(spec.build);
        return Promise.resolve({
          warnings: [],
          creatures: [{ name: "Road Bandit", count: 4, xp: 25 }],
          body: "Rated body.",
        });
      },
    };
    const set = await plan(
      await salt(),
      draft({
        added: [
          {
            name: "Built",
            notes: "typed notes",
            build: { marker: 1 },
            creatures: [{ name: "Road Bandit", count: 3 }],
          },
        ],
      }),
      builder,
    );
    expect(seen).toEqual([{ marker: 1 }]);
    const text = after(set, `${DIR}/encounters/Built.md`) ?? "";
    expect(text).toContain("Rated body.");
    expect(text).not.toContain("typed notes");
    expect(text).toContain("4: {creature: Road Bandit, xp: 25}");
  });

  it("writes no xp with the manual builder and uses the DM's difficulty", async () => {
    const set = await plan(
      await salt(),
      draft({
        added: [
          { name: "Plain", difficulty: "low", creatures: [{ name: "Road Bandit", count: 1 }] },
        ],
      }),
    );
    const text = after(set, `${DIR}/encounters/Plain.md`) ?? "";
    expect(text).not.toContain("bts-xp");
    expect(parseNote(text).frontmatter?.["bts-difficulty"]).toBe("low");
  });
});
