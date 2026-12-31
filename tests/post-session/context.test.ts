import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { findCampaigns } from "../../src/core/campaigns";
import { buildNoteIndex } from "../../src/core/note-index";
import { buildContext } from "../../src/core/post-session/context";
import { InMemoryVault } from "../helpers/in-memory-vault";
import { NodeFsVault } from "../helpers/node-fs-vault";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

async function load(root: string) {
  const index = await buildNoteIndex(new NodeFsVault(`${repoRoot}${root}`));
  const campaigns = findCampaigns(index);
  return { index, campaigns };
}

describe("buildContext on the template vault", () => {
  it("groups the campaign notes by type", async () => {
    const { index, campaigns } = await load("template-vault");
    const ctx = buildContext(index, campaigns[0]!, campaigns);
    expect(ctx.campaign.name).toBe("The Salt Road");
    expect(ctx.sessions.map((s) => [s.number, s.name, s.status])).toEqual([
      [1, "Session 1", "played"],
      [2, "Session 2", "prepped"],
    ]);
    expect(ctx.pcs).toHaveLength(2);
    expect(ctx.npcs).toHaveLength(3);
    expect(ctx.threads).toHaveLength(3);
    expect(ctx.loot).toHaveLength(2);
    expect(ctx.locations).toHaveLength(3);
    expect(ctx.allPaths).toContain("campaigns/salt-road/The Salt Road.md");
    expect(ctx.sessions[0]?.fm["bts-type"]).toBe("session");
  });

  it("finds the folders of existing notes", async () => {
    const { index, campaigns } = await load("template-vault");
    const { folders } = buildContext(index, campaigns[0]!, campaigns);
    expect(folders.session).toBe("campaigns/salt-road/sessions");
    expect(folders.npc).toBe("campaigns/salt-road/npcs");
    expect(folders.thread).toBe("campaigns/salt-road/threads");
    expect(folders.loot).toBe("campaigns/salt-road/loot");
    expect(folders.location).toBe("campaigns/salt-road/locations");
    expect(folders.event).toBe("campaigns/salt-road/events");
  });
});

describe("buildContext on two campaigns", () => {
  it("shows each campaign only its own notes", async () => {
    const { index, campaigns } = await load("fixtures/vaults/multi-campaign");
    expect(campaigns).toHaveLength(2);
    for (const c of campaigns) {
      const ctx = buildContext(index, c, campaigns);
      expect(ctx.sessions).toHaveLength(1);
      expect(ctx.sessions[0]?.path.startsWith(`${c.folder}/`)).toBe(true);
      expect(ctx.npcs).toHaveLength(1);
      expect(ctx.threads).toHaveLength(1);
      expect(ctx.allPaths.every((p) => p.startsWith(`${c.folder}/`))).toBe(true);
    }
  });
});

describe("buildContext on an empty campaign", () => {
  it("falls back to conventional folders and empty lists", async () => {
    const index = await buildNoteIndex(
      new InMemoryVault({ "Camp/Camp.md": "---\nbts-type: campaign\nbts-id: camp\n---\n" }),
    );
    const campaigns = findCampaigns(index);
    const ctx = buildContext(index, campaigns[0]!, campaigns);
    expect(ctx.sessions).toEqual([]);
    expect(ctx.pcs).toEqual([]);
    expect(ctx.folders.session).toBe("Camp/sessions");
    expect(ctx.folders.event).toBe("Camp/events");
  });

  it("sorts sessions by number and treats a bad status as undefined", async () => {
    const note = (n: number, status: string) =>
      `---\nbts-type: session\nbts-session: ${n}\nbts-status: ${status}\n---\n`;
    const index = await buildNoteIndex(
      new InMemoryVault({
        "C/C.md": "---\nbts-type: campaign\nbts-id: c\n---\n",
        "C/s/b.md": note(10, "played"),
        "C/s/a.md": note(2, "weird"),
      }),
    );
    const campaigns = findCampaigns(index);
    const ctx = buildContext(index, campaigns[0]!, campaigns);
    expect(ctx.sessions.map((s) => s.number)).toEqual([2, 10]);
    expect(ctx.sessions[0]?.status).toBeUndefined();
  });
});
