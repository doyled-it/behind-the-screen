import { describe, expect, it } from "vitest";
import { findCampaigns } from "../../src/core/campaigns";
import { buildNoteIndex } from "../../src/core/note-index";
import { partyFromIndex } from "../../src/core/encounters/party";
import { InMemoryVault } from "../helpers/in-memory-vault";

const pc = (extra: string) => `---\nbts-type: pc\n${extra}---\n# PC\n`;
const campaign = (id: string) => `---\nbts-type: campaign\nbts-id: ${id}\n---\n# C\n`;

async function index(files: Record<string, string>) {
  return buildNoteIndex(new InMemoryVault(files));
}

describe("partyFromIndex", () => {
  it("reads PCs, names from the key or file name, sorted by name", async () => {
    const idx = await index({
      "pcs/Zed.md": pc("level: 2\n"),
      "pcs/b.md": pc("name: Bree\nlevel: 4\n"),
      "npcs/n.md": "---\nbts-type: npc\nlevel: 9\n---\n",
    });
    expect(partyFromIndex(idx)).toEqual([
      { name: "Bree", level: 4 },
      { name: "Zed", level: 2 },
    ]);
  });

  it("skips retired and dead PCs, keeps other statuses", async () => {
    const idx = await index({
      "a.md": pc("name: A\nlevel: 1\nbts-status: retired\n"),
      "b.md": pc("name: B\nlevel: 1\nbts-status: dead\n"),
      "c.md": pc("name: C\nlevel: 1\nbts-status: active\n"),
      "d.md": pc("name: D\nlevel: 1\nbts-status: away\n"),
      "e.md": pc("name: E\nlevel: 1\n"),
    });
    expect(partyFromIndex(idx).map((p) => p.name)).toEqual(["C", "D", "E"]);
  });

  it("keeps each campaign's party apart", async () => {
    const idx = await index({
      "campaigns/one/One.md": campaign("one"),
      "campaigns/two/Two.md": campaign("two"),
      "campaigns/one/pcs/Ann.md": pc("name: Ann\nlevel: 1\n"),
      "campaigns/two/pcs/Bo.md": pc("name: Bo\nlevel: 2\n"),
      "campaigns/two/pcs/Cy.md": pc('name: Cy\nlevel: 3\nbts-campaign: "[[One]]"\n'),
    });
    const campaigns = findCampaigns(idx);
    const one = campaigns.find((c) => c.id === "one")!;
    const two = campaigns.find((c) => c.id === "two")!;
    expect(partyFromIndex(idx, { campaign: one, campaigns }).map((p) => p.name)).toEqual([
      "Ann",
      "Cy",
    ]);
    expect(partyFromIndex(idx, { campaign: two, campaigns }).map((p) => p.name)).toEqual(["Bo"]);
  });

  it("defaults campaigns to [campaign]", async () => {
    const idx = await index({
      "c/C.md": campaign("c"),
      "x/Loose.md": pc("name: Loose\nlevel: 1\n"),
    });
    const [only] = findCampaigns(idx);
    expect(partyFromIndex(idx, { campaign: only! }).map((p) => p.name)).toEqual(["Loose"]);
  });

  it("filters names case-insensitively", async () => {
    const idx = await index({
      "a.md": pc("name: Orrin Hask\nlevel: 3\n"),
      "b.md": pc("name: Tamsin Vale\nlevel: 3\n"),
    });
    expect(partyFromIndex(idx, { names: ["orrin hask"] }).map((p) => p.name)).toEqual([
      "Orrin Hask",
    ]);
  });

  it("passes level through raw", async () => {
    const idx = await index({ "a.md": pc('name: A\nlevel: "4"\n'), "b.md": pc("name: B\n") });
    const party = partyFromIndex(idx);
    expect(party[0]).toEqual({ name: "A", level: "4" });
    expect(party[1]?.level).toBeUndefined();
  });
});
