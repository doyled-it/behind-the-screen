import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { buildNoteIndex } from "../../src/core/note-index";
import { findCampaigns } from "../../src/core/campaigns";
import { partyFromIndex } from "../../src/core/encounters/party";
import { resolveCreatures } from "../../src/core/encounters/creatures";
import { rateEncounter } from "../../src/core/encounters/rate";
import { InMemoryVault } from "../helpers/in-memory-vault";
import { NodeFsVault } from "../helpers/node-fs-vault";

const root = fileURLToPath(new URL("../../template-vault", import.meta.url));

describe("encounter input from the template vault", () => {
  it("reads the party and rates a Marsh Hound at 50 XP", async () => {
    const index = await buildNoteIndex(new NodeFsVault(root));
    const campaigns = findCampaigns(index);
    const party = partyFromIndex(index, { campaign: campaigns[0]!, campaigns });
    expect(party).toEqual([
      { name: "Orrin Hask", level: 3 },
      { name: "Tamsin Vale", level: 3 },
    ]);
    const { creatures, warnings } = resolveCreatures(index, [{ reference: "Marsh Hound" }]);
    expect(warnings).toEqual([]);
    expect(creatures[0]?.cr).toBe(0.25);
    expect(rateEncounter({ party, creatures }).totalXp).toBe(50);
  });

  it("raises pc-no-level for a PC note without a level", async () => {
    const index = await buildNoteIndex(
      new InMemoryVault({ "pc.md": "---\nbts-type: pc\nname: Lost\n---\n" }),
    );
    const rating = rateEncounter({ party: partyFromIndex(index), creatures: [] });
    expect(rating.warnings.map((w) => w.code)).toContain("pc-no-level");
  });
});
