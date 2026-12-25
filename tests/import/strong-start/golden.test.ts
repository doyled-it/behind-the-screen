import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseNote } from "../../../src/core/frontmatter";
import { planStrongStartImport } from "../../../src/core/import/strong-start/plan";
import type { ImportPlan } from "../../../src/core/import/strong-start/types";
import { validateNote } from "../../../src/core/validator";
import { InMemoryVault } from "../../helpers/in-memory-vault";
import { NodeFsVault } from "../../helpers/node-fs-vault";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../../fixtures/strong-start");

const beforeVault = new NodeFsVault(path.join(root, "before"));
const afterVault = new NodeFsVault(path.join(root, "after"));

async function readAll(vault: NodeFsVault): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const p of await vault.listFiles()) out[p] = await vault.read(p);
  return out;
}

function frontmatterHead(text: string): string {
  const end = text.indexOf("\n---", 4);
  return text.slice(0, end + 1);
}

async function load(): Promise<{
  plan: ImportPlan;
  before: Record<string, string>;
  after: Record<string, string>;
}> {
  return {
    plan: await planStrongStartImport(beforeVault),
    before: await readAll(beforeVault),
    after: await readAll(afterVault),
  };
}

describe("Strong Start fixtures", () => {
  it("matches the golden files for every planned import", async () => {
    const { plan, after } = await load();
    const imports = plan.notes.filter((n) => n.action === "import");
    expect(imports.length).toBeGreaterThan(12);
    for (const n of imports) expect(after[n.path], n.path).toBe(n.after);
  });

  it("leaves every other file identical to its before", async () => {
    const { plan, before, after } = await load();
    const imported = new Set(plan.notes.filter((n) => n.action === "import").map((n) => n.path));
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    for (const p of Object.keys(before)) {
      if (!imported.has(p)) expect(after[p], p).toBe(before[p]);
    }
  });

  it("produces notes that validate with zero errors", async () => {
    const { plan } = await load();
    for (const n of plan.notes.filter((x) => x.action === "import")) {
      const errors = validateNote(n.path, n.after).issues.filter((i) => i.severity === "error");
      expect(errors, n.path).toEqual([]);
    }
  });

  it("only adds: original frontmatter lines and body stay, lazyCampaign is unchanged", async () => {
    const { plan } = await load();
    for (const n of plan.notes.filter((x) => x.action === "import")) {
      expect(n.after.startsWith(frontmatterHead(n.before)), n.path).toBe(true);
      expect(n.after.includes(parseNote(n.before).body), n.path).toBe(true);
      const lazy = parseNote(n.before).frontmatter?.lazyCampaign;
      expect(parseNote(n.after).frontmatter?.lazyCampaign, n.path).toEqual(lazy);
    }
  });

  it("is idempotent: planning the result imports nothing and changes nothing", async () => {
    const { after } = await load();
    const again = await planStrongStartImport(new InMemoryVault(after));
    expect(again.notes.filter((n) => n.action === "import")).toEqual([]);
    for (const n of again.notes) expect(n.after).toBe(n.before);
  });

  it("warns about malformed notes and never throws", async () => {
    const { plan } = await load();
    const byPath = new Map(plan.notes.map((n) => [n.path, n]));
    const m = (name: string) => byPath.get(`Ashfall Reach/Malformed/${name}.md`);
    expect(m("Wrong Type")).toMatchObject({ action: "skip", reason: "unknown-type" });
    expect(m("Unknown Kind")).toMatchObject({ action: "skip", reason: "unknown-type" });
    expect(m("Bad Level")?.warnings.map((w) => w.code)).toEqual(["bad-field"]);
    expect(m("Bad AC")?.warnings.map((w) => w.code)).toEqual([
      "bad-field",
      "bad-field",
      "bad-field",
    ]);
    expect(m("Bad Status")?.warnings.map((w) => w.code)).toEqual(["bad-field", "bad-field"]);
    expect(m("Lost Link")).toMatchObject({ action: "skip", reason: "no-session-number" });
    expect(m("Session 9")).toMatchObject({ action: "import" });
    expect(m("Session 9")?.warnings.map((w) => w.code)).toEqual(["campaign-fallback", "bad-field"]);
  });

  it("leaves already-standard, plain and template notes untouched", async () => {
    const { plan } = await load();
    const byPath = new Map(plan.notes.map((n) => [n.path, n]));
    expect(byPath.get("Ashfall Reach/NPCs/Mags.md")).toBeUndefined();
    expect(byPath.get("Ashfall Reach/NPCs/Hybrid.md")).toMatchObject({
      action: "skip",
      reason: "already-standard",
    });
    expect(byPath.has("Plain.md")).toBe(false);
    expect(byPath.has("_templates/Session Template.md")).toBe(false);
  });

  it("keeps CRLF and no-final-newline notes in their own style", async () => {
    const { plan } = await load();
    const crlf = plan.notes.find((n) => n.path === "Tidewater/Sessions/Session 7.md");
    expect(crlf?.after.replace(/\r\n/g, "")).not.toContain("\n");
    const bare = plan.notes.find((n) => n.path === "Tidewater/NPCs/Harbour Master.md");
    expect(bare?.before.endsWith("\n")).toBe(false);
    expect(bare?.action).toBe("import");
  });
});
