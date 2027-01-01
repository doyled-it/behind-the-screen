import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { findCampaigns } from "../../src/core/campaigns";
import { applyChangeSet, type ChangeSet } from "../../src/core/edit/changes";
import { buildNoteIndex } from "../../src/core/note-index";
import { buildContext } from "../../src/core/post-session/context";
import { emptyDraft, type Draft } from "../../src/core/post-session/draft";
import { buildChangeSet } from "../../src/core/post-session/plan";
import { newNote, uniquePath } from "../../src/core/post-session/skeletons";
import { validateNote } from "../../src/core/validator";
import { InMemoryWritableVault } from "../helpers/in-memory-writable-vault";
import { NodeFsVault } from "../helpers/node-fs-vault";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const S2 = "campaigns/salt-road/sessions/Session 2.md";
const NPC = "campaigns/salt-road/npcs/Maro Pell.md";
const THREAD = "campaigns/salt-road/threads/Toll Dispute.md";
const LOOT = "campaigns/salt-road/loot/Brass Compass.md";

async function files(root: string): Promise<Record<string, string>> {
  const disk = new NodeFsVault(`${repoRoot}${root}`);
  const out: Record<string, string> = {};
  for (const p of await disk.listFiles()) out[p] = await disk.read(p);
  return out;
}

async function plan(
  vault: InMemoryWritableVault,
  draft: Draft,
  campaignIndex = 0,
): Promise<ChangeSet> {
  const index = await buildNoteIndex(vault);
  const campaigns = findCampaigns(index);
  const ctx = buildContext(index, campaigns[campaignIndex]!, campaigns);
  return buildChangeSet(vault, ctx, draft);
}

async function salt(): Promise<InMemoryWritableVault> {
  return new InMemoryWritableVault(await files("template-vault"));
}

function change(set: ChangeSet, path: string) {
  return set.changes.find((c) => c.path === path);
}

describe("buildChangeSet", () => {
  it("returns no changes for an empty draft", async () => {
    const set = await plan(await salt(), emptyDraft(S2));
    expect(set.changes).toEqual([]);
    expect(set.label).toBe("Post-session: Session 2");
  });

  it("when: marks the session played, and creates an event note", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      when: {
        played: "2026-12-20",
        attendees: ["campaigns/salt-road/pcs/Orrin Hask.md"],
        fcDate: "1203-04-14",
        fcEnd: "1203-04-16",
        events: [{ name: "Bridge Falls", date: "1203-04-15", description: "The bridge goes." }],
      },
    });
    const s = change(set, S2)!.after;
    expect(s).toContain("bts-status: played");
    expect(s).toContain('bts-played: "2026-12-20"');
    expect(s).toContain('fc-end: "1203-04-16"');
    expect(s).toContain('  - "[[Orrin Hask]]"');
    expect(s).toContain("bts-steps-done");
    const ev = set.changes.find((c) => c.kind === "create")!;
    expect(ev.path).toBe("campaigns/salt-road/events/Bridge Falls.md");
    expect(ev.after).toContain('fc-date: "1203-04-15"');
    expect(ev.after).toContain("# Bridge Falls");
  });

  it("log: replaces the placeholders", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      log: { gm: "They searched the toll house.", recap: "You found a warm fire." },
    });
    const s = change(set, S2)!.after;
    expect(s).toContain("> They searched the toll house.");
    expect(s).toContain("You found a warm fire.");
    expect(s).not.toContain("Not yet played.");
  });

  it("secrets: ticks one and carries another into a created Session 3", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      secrets: { revealed: ["s-7a8b9c"], carry: ["s-0d1e2f"] },
      next: { seeds: ["Chase the toll keeper"], createNext: true },
    });
    expect(change(set, S2)!.after).toContain("- [x] The toll keeper left");
    const s3 = set.changes.find((c) => c.kind === "create")!;
    expect(s3.path).toBe("campaigns/salt-road/sessions/Session 3.md");
    expect(s3.after).toContain("bts-session: 3");
    expect(s3.after).toContain("bts-status: planned");
    expect(s3.after).toContain(
      "> - [ ] The Wardens were paid to look away during the ambush. ^s-0d1e2f",
    );
    expect(s3.after).toContain("> - Chase the toll keeper");
    expect(set.notes).toEqual([]);
  });

  it("secrets: notes the lack of a next session", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      secrets: { revealed: [], carry: ["s-0d1e2f"] },
    });
    expect(set.notes.join(" ")).toMatch(/no next session/i);
  });

  it("secrets: gives a carried secret with no id a new one", async () => {
    const vault = await salt();
    const text = await vault.read(S2);
    const noId = text.replace(" ^s-0d1e2f", "");
    await vault.modify(S2, text, noId);
    const index = await buildNoteIndex(vault);
    const set = await plan(vault, {
      sessionPath: S2,
      secrets: {
        revealed: [],
        carry: ["line:" + noId.split("\n").findIndex((l) => l.includes("Wardens were paid"))],
      },
      next: { seeds: [], createNext: true },
    });
    expect(index.length).toBeGreaterThan(0);
    const s3 = set.changes.find((c) => c.kind === "create")!;
    expect(s3.after).toMatch(/Wardens were paid to look away during the ambush\. \^s-[0-9a-f]{6}/);
  });

  it("npcs: updates are idempotent and add new notes", async () => {
    const vault = await salt();
    const draft: Draft = {
      sessionPath: S2,
      npcs: {
        updates: [
          { path: NPC, status: "missing", location: "Ford Town", note: "Vanished at dusk." },
        ],
        added: [{ name: "Tolla Reed", role: "toll keeper" }],
      },
    };
    const set = await plan(vault, draft);
    const n = change(set, NPC)!.after;
    expect(n).toContain("bts-status: missing");
    expect(n).toContain("Session 2: Vanished at dusk.");
    expect(change(set, S2)!.after).toContain('"[[Maro Pell]]"');
    expect(change(set, S2)!.after).toContain('"[[Tolla Reed]]"');
    const created = change(set, "campaigns/salt-road/npcs/Tolla Reed.md")!;
    expect(created.kind).toBe("create");
    expect(created.after).toContain("bts-role: toll keeper");
    await applyChangeSet(vault, set);
    expect((await plan(vault, draft)).changes).toEqual([]);
  });

  it("threads: resolve sets the closing session", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      threads: {
        updates: [{ path: THREAD, action: "resolve", note: "Settled at the ford." }],
        added: [{ name: "The Toll Keeper", kind: "mystery" }],
      },
    });
    const t = change(set, THREAD)!.after;
    expect(t).toContain("bts-status: resolved");
    expect(t).toContain('bts-closed: "[[Session 2]]"');
    expect(t).toContain("Session 2: Settled at the ford.");
    const made = change(set, "campaigns/salt-road/threads/The Toll Keeper.md")!;
    expect(made.after).toContain('bts-opened: "[[Session 2]]"');
  });

  it("loot: creates a note with bts-found and updates a holder", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      loot: {
        added: [
          { name: "Silver Key", holder: "campaigns/salt-road/pcs/Tamsin Vale.md", value: "10 gp" },
        ],
        updates: [{ path: LOOT, holder: "campaigns/salt-road/pcs/Tamsin Vale.md" }],
      },
    });
    const made = change(set, "campaigns/salt-road/loot/Silver Key.md")!;
    expect(made.after).toContain('bts-found: "[[Session 2]]"');
    expect(made.after).toContain('bts-holder: "[[Tamsin Vale]]"');
    expect(change(set, LOOT)!.after).toContain('bts-holder: "[[Tamsin Vale]]"');
  });

  it("places: links visited and new locations", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      places: {
        visited: ["campaigns/salt-road/locations/Ford Town.md"],
        added: [
          {
            name: "Wren Hollow",
            parent: "campaigns/salt-road/locations/Marlow Reach.md",
            kind: "site",
          },
        ],
      },
    });
    const s = change(set, S2)!.after;
    expect(s).toContain('"[[Ford Town]]"');
    expect(s).toContain('"[[Wren Hollow]]"');
    expect(change(set, "campaigns/salt-road/locations/Wren Hollow.md")!.after).toContain(
      'bts-parent: "[[Marlow Reach]]"',
    );
  });

  it("every written note passes the validator, and steps-done lists the present steps", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      when: {
        played: "2026-12-20",
        attendees: [],
        events: [{ name: "Storm", date: "1203-04-15" }],
      },
      log: { gm: "x", recap: "y" },
      secrets: { revealed: ["s-7a8b9c"], carry: ["s-0d1e2f"] },
      npcs: { updates: [], added: [{ name: "Tolla Reed" }] },
      threads: { updates: [], added: [{ name: "Quiet", kind: "hook" }] },
      loot: { added: [{ name: "Coin" }], updates: [] },
      places: { visited: [], added: [{ name: "Wren Hollow" }] },
      next: { seeds: ["A"], createNext: true },
    });
    expect(set.changes).toHaveLength(7);
    for (const c of set.changes) {
      const errors = validateNote(c.path, c.after).issues.filter((i) => i.severity === "error");
      expect(errors, c.path).toEqual([]);
    }
    const s = change(set, S2)!.after;
    for (const id of [
      "post-when",
      "post-log",
      "post-secrets",
      "post-npcs",
      "post-threads",
      "post-loot",
      "post-places",
      "post-next",
    ]) {
      expect(s).toContain(`- ${id}`);
    }
    const paths = set.changes.map((c) => c.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("lists only the present steps", async () => {
    const set = await plan(await salt(), { sessionPath: S2, log: { gm: "", recap: "Hi" } });
    const s = change(set, S2)!.after;
    expect(s).toContain("- post-log");
    expect(s).not.toContain("post-when");
  });

  it("adds sections to a session with no callout", async () => {
    const vault = await salt();
    const text = await vault.read(S2);
    const bare = text.slice(0, text.indexOf("> [!bts-gm]")) + "## Recap\n\nNot yet played.\n";
    await vault.modify(S2, text, bare);
    const set = await plan(vault, { sessionPath: S2, log: { gm: "Notes", recap: "" } });
    const s = change(set, S2)!.after;
    expect(s).toContain("> [!bts-gm]- GM notes");
    expect(s).toContain("> ## Log");
    expect(s).toContain("> Notes");
  });

  it("creates the session when none is chosen", async () => {
    const vault = new InMemoryWritableVault({
      "C/C.md": "---\nbts-type: campaign\n---\n# C\n",
    });
    const set = await plan(vault, {
      sessionPath: null,
      createSessionNumber: 1,
      log: { gm: "Began.", recap: "" },
    });
    const made = set.changes.find((c) => c.kind === "create")!;
    expect(made.path).toBe("C/sessions/Session 1.md");
    expect(made.after).toContain("> Began.");
    expect(made.after).toContain("- post-log");
  });
});

describe("two campaigns in one vault", () => {
  it("touches only the chosen campaign and uses path links", async () => {
    const vault = new InMemoryWritableVault(await files("fixtures/vaults/multi-campaign"));
    const alpha = "campaigns/alpha-road/sessions/Session 1.md";
    const set = await plan(vault, {
      sessionPath: alpha,
      npcs: {
        updates: [{ path: "campaigns/alpha-road/npcs/Alpha Keeper.md", note: "Met." }],
        added: [],
      },
      threads: {
        updates: [{ path: "campaigns/alpha-road/threads/Alpha Errand.md", action: "resolve" }],
        added: [],
      },
    });
    expect(set.changes.length).toBeGreaterThan(0);
    for (const c of set.changes) expect(c.path.startsWith("campaigns/alpha-road/")).toBe(true);
    const thread = change(set, "campaigns/alpha-road/threads/Alpha Errand.md")!.after;
    expect(thread).toContain('bts-closed: "[[campaigns/alpha-road/sessions/Session 1]]"');
  });
});

describe("skeletons", () => {
  it("builds an npc note like the template", () => {
    const text = newNote(
      "npc",
      { name: "Tolla Reed", "bts-role": "toll keeper" },
      "[[The Salt Road]]",
    );
    expect(text).toBe(
      '---\nbts-type: npc\nbts-campaign: "[[The Salt Road]]"\nbts-role: toll keeper\n---\n\n# Tolla Reed\n\nTolla Reed.\n',
    );
  });

  it("omits empty fields", () => {
    const text = newNote("location", { name: "X", "bts-parent": "", "bts-kind": "site" }, "[[C]]");
    expect(text).not.toContain("bts-parent");
    expect(text).toContain("bts-kind: site");
  });

  it("builds a session with a callout", () => {
    const text = newNote(
      "session",
      { name: "Session 3", "bts-session": "3", "bts-status": "planned" },
      "[[C]]",
    );
    expect(text).toContain("bts-session: 3\n");
    expect(text).toContain("> [!bts-gm]- GM notes");
    expect(text).toContain("## Recap");
  });

  it("uniquePath adds a numeric suffix on collision", () => {
    const taken = new Set(["a/Bob.md", "a/Bob 2.md"]);
    expect(uniquePath("a", "Bob", taken)).toBe("a/Bob 3.md");
    expect(uniquePath("a", "Amy", taken)).toBe("a/Amy.md");
  });

  it("uniquePath treats a name that differs only in case as taken, as macOS and iOS do", () => {
    const taken = new Set(["a/Ambush at the Ford.md"]);
    expect(uniquePath("a", "ambush at the ford", taken)).toBe("a/ambush at the ford 2.md");
  });

  it("links the note that has the name in another case instead of creating it", async () => {
    const set = await plan(await salt(), {
      sessionPath: S2,
      npcs: { updates: [], added: [{ name: "maro pell" }] },
    });
    expect(set.changes.filter((c) => c.kind === "create")).toEqual([]);
  });
});
