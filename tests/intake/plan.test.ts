import { describe, expect, it } from "vitest";
import type { Campaign } from "../../src/core/campaigns";
import { buildPcNote, campaignLink } from "../../src/core/intake/pc-note";
import { planIntakeImport } from "../../src/core/intake/plan";
import { parsePayload } from "../../src/core/intake/payload";
import type { IntakeRecord } from "../../src/core/intake/types";
import { InMemoryVault } from "../helpers/in-memory-vault";
import { conn, freshKeys, signWith, vector } from "./helpers";

const campaign: Campaign = {
  id: "the-dungeon-games",
  name: "The Dungeon Games",
  path: "campaigns/dungeon/The Dungeon Games.md",
  folder: "campaigns/dungeon",
};
const base = { [campaign.path]: "---\nbts-type: campaign\n---\n" };
const rec = vector.record;
const parsed = parsePayload(rec.payload);
if (!parsed.ok) throw new Error("fixture");
const wrenNote = buildPcNote(parsed.value, campaignLink(campaign, [campaign.path]));
const wrenPath = "campaigns/dungeon/pcs/Wren Ash.md";

describe("planIntakeImport", () => {
  it("plans a create and never writes", async () => {
    const vault = new InMemoryVault(base);
    const plan = await planIntakeImport([rec], conn, vault, campaign);
    expect(plan.campaign).toBe(campaign);
    expect(plan.entries).toHaveLength(1);
    expect(plan.entries[0]).toMatchObject({
      id: rec.id,
      name: "Wren Ash",
      path: wrenPath,
      action: "create",
      before: "",
      after: wrenNote,
    });
    expect(plan.entries[0]?.diff.every((l) => l.kind === "add")).toBe(true);
    expect(await vault.listFiles()).toEqual([campaign.path]);
  });

  it("plans unchanged when the note is already identical (crash between write and ack)", async () => {
    const vault = new InMemoryVault({ ...base, [wrenPath]: wrenNote });
    const plan = await planIntakeImport([rec], conn, vault, campaign);
    expect(plan.entries[0]).toMatchObject({ action: "unchanged", path: wrenPath });
  });

  it("plans a conflict with a diff when the note differs", async () => {
    const edited = wrenNote.replace("- Want: Bread for all", "- Want: Cake");
    const vault = new InMemoryVault({ ...base, [wrenPath]: edited });
    const plan = await planIntakeImport([rec], conn, vault, campaign);
    const e = plan.entries[0];
    expect(e).toMatchObject({
      action: "conflict",
      path: wrenPath,
      before: edited,
      after: wrenNote,
    });
    expect(e?.diff).toContainEqual({ kind: "del", text: "- Want: Cake" });
    expect(e?.diff).toContainEqual({ kind: "add", text: "- Want: Bread for all" });
  });

  it("finds an existing note whose path differs only by case", async () => {
    const lower = "campaigns/dungeon/pcs/wren ash.md";
    const vault = new InMemoryVault({ ...base, [lower]: wrenNote });
    const plan = await planIntakeImport([rec], conn, vault, campaign);
    expect(plan.entries[0]).toMatchObject({ action: "unchanged", path: lower });
  });

  it("rejects a tampered record with the verify reason", async () => {
    const bad = { ...rec, payload: rec.payload.replace("Wren", "Wran") };
    const plan = await planIntakeImport([bad], conn, new InMemoryVault(base), campaign);
    expect(plan.entries[0]).toMatchObject({
      id: rec.id,
      action: "rejected",
      reason: "bad-signature",
      path: "",
    });
  });

  it("rejects a record for another campaign", async () => {
    const plan = await planIntakeImport(
      [{ ...rec, campaign: "other" }],
      conn,
      new InMemoryVault(base),
      campaign,
    );
    expect(plan.entries[0]).toMatchObject({ action: "rejected", reason: "wrong-campaign" });
  });

  it("gives two records with one name distinct paths", async () => {
    const keys = await freshKeys();
    const k = { ...conn, key: keys.publicJwk };
    const mk = async (id: string): Promise<IntakeRecord> => {
      const r = { ...rec, id };
      return { ...r, sig: await signWith(keys.privateJwk, r) };
    };
    const plan = await planIntakeImport(
      [await mk("a1"), await mk("b2")],
      k,
      new InMemoryVault(base),
      campaign,
    );
    expect(plan.entries.map((e) => e.path)).toEqual([
      wrenPath,
      "campaigns/dungeon/pcs/Wren Ash 2.md",
    ]);
    expect(plan.entries.every((e) => e.action === "create")).toBe(true);
  });

  it("rejects a note that would not validate", async () => {
    const keys = await freshKeys();
    // A level the site would never send but whose payload parse still passes: use a valid payload,
    // then make the campaign link unusable by giving the campaign a name that breaks the wikilink.
    const weird: Campaign = { ...campaign, name: "x", path: "x]].md", folder: "c" };
    const k = { ...conn, key: keys.publicJwk };
    const r = { ...rec };
    const plan = await planIntakeImport(
      [{ ...r, sig: await signWith(keys.privateJwk, r) }],
      k,
      new InMemoryVault({ [weird.path]: "" }),
      weird,
    );
    expect(plan.entries[0]).toMatchObject({ action: "rejected", reason: "would-not-validate" });
  });

  it("gives an empty plan for an empty pull", async () => {
    const plan = await planIntakeImport([], conn, new InMemoryVault(base), campaign);
    expect(plan.entries).toEqual([]);
  });
});
