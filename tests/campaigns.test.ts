import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import {
  findCampaigns,
  getActiveCampaign,
  resolveCampaign,
  type Campaign,
} from "../src/core/campaigns";
import { buildNoteIndex, indexFromSources } from "../src/core/note-index";
import { InMemoryVault } from "./helpers/in-memory-vault";
import { NodeFsVault } from "./helpers/node-fs-vault";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));

function campaignNote(id: string | null, extra = ""): string {
  const idLine = id === null ? "" : `bts-id: ${id}\n`;
  return `---\nbts-type: campaign\n${idLine}${extra}---\n# C\n`;
}

function sessionNote(link?: string): string {
  const line = link === undefined ? "" : `bts-campaign: "${link}"\n`;
  return `---\nbts-type: session\n${line}---\n# S\n`;
}

async function setup(files: Record<string, string>) {
  const index = await buildNoteIndex(new InMemoryVault(files));
  const campaigns = findCampaigns(index);
  const find = (path: string) => {
    const note = index.find((n) => n.path === path);
    if (!note) throw new Error(`no note ${path}`);
    return note;
  };
  return { index, campaigns, find };
}

describe("buildNoteIndex", () => {
  it("keeps notes with frontmatter and skips dot-directories, templates and other files", async () => {
    const index = await buildNoteIndex(
      new InMemoryVault({
        "a.md": "---\nbts-type: x\n---\nbody",
        "plain.md": "no frontmatter",
        ".obsidian/n.md": "---\nk: v\n---\n",
        "_templates/t.md": "---\nk: v\n---\n",
        "campaigns/x/_templates/t.md": "---\nk: v\n---\n",
        "img.png": "binary",
      }),
    );
    expect(index.map((n) => n.path)).toEqual(["a.md"]);
    expect(index[0]).not.toHaveProperty("body");
  });

  it("builds from pre-parsed sources with the same path filter", () => {
    const index = indexFromSources([
      { path: "a.md", frontmatter: { "bts-type": "campaign" } },
      { path: "b.md", frontmatter: null },
      { path: "_templates/c.md", frontmatter: { k: 1 } },
    ]);
    expect(index.map((n) => n.path)).toEqual(["a.md"]);
  });
});

describe("campaigns in the template vault", () => {
  it("finds the one campaign", async () => {
    const index = await buildNoteIndex(new NodeFsVault(`${repoRoot}template-vault`));
    const campaigns = findCampaigns(index);
    expect(campaigns).toEqual([
      {
        id: "salt-road",
        name: "The Salt Road",
        path: "campaigns/salt-road/The Salt Road.md",
        folder: "campaigns/salt-road",
        status: "active",
        system: "dnd5e-2024",
      },
    ]);
  });

  it("does not index the campaign template", async () => {
    const index = await buildNoteIndex(new NodeFsVault(`${repoRoot}template-vault`));
    expect(index.some((n) => n.path.includes("_templates"))).toBe(false);
  });

  it("resolves session zero through its bts-campaign link", async () => {
    const index = await buildNoteIndex(new NodeFsVault(`${repoRoot}template-vault`));
    const campaigns = findCampaigns(index);
    const note = index.find((n) => n.path.endsWith("Session zero.md"));
    if (!note) throw new Error("missing note");
    expect(resolveCampaign(note, campaigns)?.via).toBe("bts-campaign");
  });
});

describe("campaigns in the multi-campaign fixture", () => {
  const root = `${repoRoot}fixtures/vaults/multi-campaign`;

  it("finds both campaigns sorted by name", async () => {
    const campaigns = findCampaigns(await buildNoteIndex(new NodeFsVault(root)));
    expect(campaigns.map((c) => [c.id, c.name])).toEqual([
      ["alpha-road", "Alpha Road"],
      ["beta-harbor", "Beta Harbor"],
    ]);
  });

  it("resolves each Session 1 to its own campaign by link", async () => {
    const index = await buildNoteIndex(new NodeFsVault(root));
    const campaigns = findCampaigns(index);
    for (const slug of ["alpha-road", "beta-harbor"]) {
      const note = index.find((n) => n.path === `campaigns/${slug}/sessions/Session 1.md`);
      if (!note) throw new Error("missing note");
      const result = resolveCampaign(note, campaigns);
      expect(result?.campaign.id).toBe(slug);
      expect(result?.via).toBe("bts-campaign");
    }
  });

  it("resolves each Session 1 by folder when bts-campaign is removed", async () => {
    const index = await buildNoteIndex(new NodeFsVault(root));
    const campaigns = findCampaigns(index);
    for (const slug of ["alpha-road", "beta-harbor"]) {
      const note = index.find((n) => n.path === `campaigns/${slug}/sessions/Session 1.md`);
      if (!note) throw new Error("missing note");
      const bare = { path: note.path, frontmatter: { "bts-type": "session" } };
      const result = resolveCampaign(bare, campaigns);
      expect(result?.campaign.id).toBe(slug);
      expect(result?.via).toBe("folder");
    }
  });
});

describe("findCampaigns", () => {
  it("falls back to the folder slug and flags a missing id", async () => {
    const { campaigns } = await setup({
      "campaigns/Dark Moor/Dark Moor.md": campaignNote(null),
      "campaigns/blank/Blank.md": '---\nbts-type: campaign\nbts-id: ""\n---\n',
    });
    expect(campaigns.map((c) => [c.id, c.missingId])).toEqual([
      ["blank", true],
      ["dark-moor", true],
    ]);
  });

  it("keeps duplicate ids and flags both", async () => {
    const { campaigns } = await setup({
      "campaigns/a/A.md": campaignNote("same"),
      "campaigns/b/B.md": campaignNote("same"),
      "campaigns/c/C.md": campaignNote("other"),
    });
    expect(campaigns.map((c) => [c.name, c.duplicateId])).toEqual([
      ["A", true],
      ["B", true],
      ["C", undefined],
    ]);
  });

  it("ignores notes of other types", async () => {
    const { campaigns } = await setup({ "x/Note.md": sessionNote() });
    expect(campaigns).toEqual([]);
  });
});

describe("resolveCampaign", () => {
  const two = {
    "campaigns/alpha/Alpha.md": campaignNote("alpha"),
    "campaigns/beta/Beta.md": campaignNote("beta"),
  };

  it("resolves a path-form link with or without .md", async () => {
    const { campaigns, find } = await setup({
      ...two,
      "loose/one.md": sessionNote("[[campaigns/beta/Beta]]"),
      "loose/two.md": sessionNote("[[campaigns/beta/Beta.md]]"),
    });
    expect(resolveCampaign(find("loose/one.md"), campaigns)?.campaign.id).toBe("beta");
    expect(resolveCampaign(find("loose/two.md"), campaigns)?.campaign.id).toBe("beta");
  });

  it("resolves a bare-name link when one campaign has that name", async () => {
    const { campaigns, find } = await setup({ ...two, "loose/n.md": sessionNote("[[Beta]]") });
    expect(resolveCampaign(find("loose/n.md"), campaigns)).toMatchObject({
      via: "bts-campaign",
      campaign: { id: "beta" },
    });
  });

  it("treats an ambiguous bare name as resolving to nothing at the link step", async () => {
    const { campaigns, find } = await setup({
      "campaigns/a/Twin.md": campaignNote("a"),
      "campaigns/b/Twin.md": campaignNote("b"),
      "campaigns/a/sessions/s.md": sessionNote("[[Twin]]"),
      "loose/s.md": sessionNote("[[Twin]]"),
    });
    expect(resolveCampaign(find("campaigns/a/sessions/s.md"), campaigns)).toMatchObject({
      via: "folder",
      campaign: { id: "a" },
    });
    expect(resolveCampaign(find("loose/s.md"), campaigns)).toBeNull();
  });

  it("strips alias and heading suffixes", async () => {
    const { campaigns, find } = await setup({
      ...two,
      "loose/a.md": sessionNote("[[campaigns/alpha/Alpha|The Alpha]]"),
      "loose/h.md": sessionNote("[[Beta#Notes]]"),
      "loose/b.md": sessionNote("[[campaigns/beta/Beta.md#Notes|Beta]]"),
    });
    expect(resolveCampaign(find("loose/a.md"), campaigns)?.campaign.id).toBe("alpha");
    expect(resolveCampaign(find("loose/h.md"), campaigns)?.campaign.id).toBe("beta");
    expect(resolveCampaign(find("loose/b.md"), campaigns)?.campaign.id).toBe("beta");
  });

  it("reads an unquoted link that YAML 1.1 parsed as nested arrays", () => {
    const campaigns = [
      {
        id: "beta",
        name: "Beta",
        path: "campaigns/beta/Beta.md",
        folder: "campaigns/beta",
      },
      { id: "alpha", name: "Alpha", path: "campaigns/alpha/Alpha.md", folder: "campaigns/alpha" },
    ] satisfies Campaign[];
    const note = { path: "loose/n.md", frontmatter: { "bts-campaign": [["Beta"]] } };
    expect(resolveCampaign(note, campaigns)?.campaign.id).toBe("beta");
  });

  it("falls through to the folder rule when the link points nowhere", async () => {
    const { campaigns, find } = await setup({
      ...two,
      "campaigns/alpha/sessions/s.md": sessionNote("[[Nowhere]]"),
    });
    expect(resolveCampaign(find("campaigns/alpha/sessions/s.md"), campaigns)).toMatchObject({
      via: "folder",
      campaign: { id: "alpha" },
    });
  });

  it("prefers the link over the folder", async () => {
    const { campaigns, find } = await setup({
      ...two,
      "campaigns/alpha/s.md": sessionNote("[[Beta]]"),
    });
    expect(resolveCampaign(find("campaigns/alpha/s.md"), campaigns)?.campaign.id).toBe("beta");
  });

  it("resolves a campaign note to itself by the folder rule", async () => {
    const { campaigns, find } = await setup(two);
    expect(resolveCampaign(find("campaigns/beta/Beta.md"), campaigns)).toMatchObject({
      via: "folder",
      campaign: { id: "beta" },
    });
  });

  it("finds the nearest ancestor folder in nested folders", async () => {
    const { campaigns, find } = await setup({
      ...two,
      "campaigns/alpha/a/b/c/deep.md": sessionNote(),
    });
    expect(resolveCampaign(find("campaigns/alpha/a/b/c/deep.md"), campaigns)?.campaign.id).toBe(
      "alpha",
    );
  });

  it("stops at an ambiguous nearest folder instead of binding to a farther campaign", async () => {
    const { campaigns, find } = await setup({
      "campaigns/world/World.md": campaignNote("world"),
      "campaigns/world/arc/A.md": campaignNote("arc-a"),
      "campaigns/world/arc/B.md": campaignNote("arc-b"),
      "campaigns/world/arc/deep/n.md": sessionNote(),
    });
    expect(resolveCampaign(find("campaigns/world/arc/deep/n.md"), campaigns)).toBeNull();
  });

  it("uses the only campaign for a note outside any campaign folder", async () => {
    const { campaigns, find } = await setup({
      "campaigns/alpha/Alpha.md": campaignNote("alpha"),
      "shared/n.md": sessionNote(),
    });
    expect(resolveCampaign(find("shared/n.md"), campaigns)).toMatchObject({
      via: "only-campaign",
      campaign: { id: "alpha" },
    });
  });

  it("returns null for a note outside any campaign folder in a two-campaign vault", async () => {
    const { campaigns, find } = await setup({ ...two, "shared/n.md": sessionNote() });
    expect(resolveCampaign(find("shared/n.md"), campaigns)).toBeNull();
  });

  it("returns null when the vault has no campaigns", async () => {
    const { campaigns, find } = await setup({ "shared/n.md": sessionNote() });
    expect(resolveCampaign(find("shared/n.md"), campaigns)).toBeNull();
  });
});

describe("getActiveCampaign", () => {
  const a: Campaign = { id: "a", name: "A", path: "a/A.md", folder: "a" };
  const b: Campaign = { id: "b", name: "B", path: "b/B.md", folder: "b" };

  it("returns null with no campaigns", () => {
    expect(getActiveCampaign([], "a")).toBeNull();
  });

  it("returns the only campaign whatever is stored", () => {
    expect(getActiveCampaign([a], null)).toBe(a);
    expect(getActiveCampaign([a], "gone")).toBe(a);
  });

  it("uses the stored id when there are several campaigns", () => {
    expect(getActiveCampaign([a, b], "b")).toBe(b);
  });

  it("returns null when the stored id is missing or unknown", () => {
    expect(getActiveCampaign([a, b], null)).toBeNull();
    expect(getActiveCampaign([a, b], "gone")).toBeNull();
  });
});
