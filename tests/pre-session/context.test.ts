import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { findCampaigns } from "../../src/core/campaigns";
import { buildNoteIndex } from "../../src/core/note-index";
import { buildContext } from "../../src/core/post-session/context";
import { loadPrepContext } from "../../src/core/pre-session/context";
import { NodeFsVault } from "../helpers/node-fs-vault";

const root = fileURLToPath(new URL("../../template-vault", import.meta.url));
const S1 = "campaigns/salt-road/sessions/Session 1.md";
const S2 = "campaigns/salt-road/sessions/Session 2.md";

async function load(sessionPath: string | null) {
  const vault = new NodeFsVault(root);
  const index = await buildNoteIndex(vault);
  const campaigns = findCampaigns(index);
  const base = buildContext(index, campaigns[0]!, campaigns);
  return loadPrepContext(vault, index, base, sessionPath);
}

describe("loadPrepContext on the template vault", () => {
  it("finds the previous session and its recap", async () => {
    const c = await load(S2);
    expect(c.session?.name).toBe("Session 2");
    expect(c.previous?.name).toBe("Session 1");
    expect(c.recap.length).toBeGreaterThan(0);
  });

  it("lists the previous session's NPCs", async () => {
    const c = await load(S2);
    expect(c.lastNpcs.map((n) => n.name)).toEqual(["Maro Pell", "Captain Bram Dowd"]);
  });

  it("orders open threads with those touched last time first and drops resolved ones", async () => {
    const c = await load(S2);
    expect(c.threads.map((t) => [t.name, t.status, t.touchedLast])).toEqual([
      ["Deliver the Salt Load", "open", true],
      ["Toll Dispute", "dormant", false],
    ]);
  });

  it("reads seeds, strong start and no carried secrets from the target", async () => {
    const c = await load(S2);
    expect(c.seeds).toHaveLength(3);
    expect(c.seeds[0]).toBe("Search the toll house and find who was here.");
    expect(c.strongStart).toContain("toll house door is open");
    expect(c.sessionText).toContain("# Session 2");
    expect(c.carried.map((s) => s.id)).toEqual(["s-7a8b9c", "s-0d1e2f", "s-3a4b5c"]);
  });

  it("lists creatures from the whole vault", async () => {
    const c = await load(S2);
    const names = c.creatures.map((n) => n.name);
    expect(names).toContain("Road Bandit");
    expect(names).toContain("Marsh Hound");
  });

  it("lists encounters with their session", async () => {
    const c = await load(S2);
    const e = c.encounters.find((x) => x.name === "Ambush at the Ford");
    expect(e?.sessionPath).toBe(S1);
    expect(c.encounterFolder).toBe("campaigns/salt-road/encounters");
  });

  it("handles a session that will be created", async () => {
    const c = await load(null);
    expect(c.session).toBeNull();
    expect(c.sessionText).toBeNull();
    expect(c.previous?.name).toBe("Session 1");
    expect(c.seeds).toEqual([]);
  });
});
