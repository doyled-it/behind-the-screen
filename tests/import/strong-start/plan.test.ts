import { describe, expect, it } from "vitest";
import { parseNote } from "../../../src/core/frontmatter";
import { planStrongStartImport, summarizePlan } from "../../../src/core/import/strong-start/plan";
import { validateNote } from "../../../src/core/validator";
import { InMemoryVault } from "../../helpers/in-memory-vault";

const CAMPAIGN = `---
lazyCampaign:
  type: campaign
  id: c-4k2j9x
  system: dnd5e
  status: active
---
# Ashfall Reach
`;

const SESSION = `---
lazyCampaign:
  type: session
  session: 1
  campaign: [[Ashfall Reach]]
  date: 2026-07-18
  status: played
  npcs:
    - [[Krek]]
    - Old Mags
  secrets:
    - text: The mill hides a shrine.
---
# Session 1

Notes.
`;

const NPC = `---
lazyCampaign:
  type: npc
  campaign: [[Ashfall Reach]]
  role: ferryman
---
# Krek
`;

const THREE = {
  "Ashfall Reach/Ashfall Reach.md": CAMPAIGN,
  "Ashfall Reach/Session 1.md": SESSION,
  "Ashfall Reach/Krek.md": NPC,
};

function frontmatterHead(text: string): string {
  const end = text.indexOf("\n---", 4);
  return text.slice(0, end + 1);
}

describe("planStrongStartImport", () => {
  it("plans a small vault so that every result validates", async () => {
    const plan = await planStrongStartImport(new InMemoryVault(THREE));
    expect(plan.notes.map((n) => [n.path, n.action])).toEqual([
      ["Ashfall Reach/Ashfall Reach.md", "import"],
      ["Ashfall Reach/Krek.md", "import"],
      ["Ashfall Reach/Session 1.md", "import"],
    ]);
    for (const n of plan.notes) {
      const errors = validateNote(n.path, n.after).issues.filter((i) => i.severity === "error");
      expect(errors, n.path).toEqual([]);
    }
    const session = plan.notes[2];
    expect(session?.added).toContainEqual(["bts-campaign", "[[Ashfall Reach]]"]);
    expect(session?.added).toContainEqual(["bts-played", "2026-07-18"]);
    expect(session?.bodyAdded).toContain("Old Mags");
    expect(plan.notes[0]?.added).toContainEqual(["bts-id", "4k2j9x"]);
  });

  it("keeps the original frontmatter lines and body in place", async () => {
    const plan = await planStrongStartImport(new InMemoryVault(THREE));
    for (const n of plan.notes) {
      expect(n.after.startsWith(frontmatterHead(n.before)), n.path).toBe(true);
      const bodyBefore = parseNote(n.before).body;
      expect(n.after.includes(bodyBefore), n.path).toBe(true);
      const lazyBefore = parseNote(n.before).frontmatter?.lazyCampaign;
      expect(parseNote(n.after).frontmatter?.lazyCampaign).toEqual(lazyBefore);
    }
  });

  it("is idempotent: a plan over the result has nothing to import", async () => {
    const plan = await planStrongStartImport(new InMemoryVault(THREE));
    const after = Object.fromEntries(plan.notes.map((n) => [n.path, n.after]));
    const again = await planStrongStartImport(new InMemoryVault(after));
    expect(again.notes.filter((n) => n.action === "import")).toEqual([]);
    expect(again.notes.every((n) => n.reason === "already-standard")).toBe(true);
  });

  it("resolves a session with no campaign link through the only campaign", async () => {
    const vault = new InMemoryVault({
      "Ashfall Reach/Ashfall Reach.md": CAMPAIGN,
      "Loose/Session 3.md": "---\nlazyCampaign:\n  type: session\n  session: 3\n---\nBody\n",
    });
    const plan = await planStrongStartImport(vault);
    const s = plan.notes.find((n) => n.path === "Loose/Session 3.md");
    expect(s?.action).toBe("import");
    expect(s?.added).toContainEqual(["bts-campaign", "[[Ashfall Reach]]"]);
    expect(s?.warnings).toEqual([]);
  });

  it("falls back with a warning when the link points nowhere", async () => {
    const vault = new InMemoryVault({
      "Ashfall Reach/Ashfall Reach.md": CAMPAIGN,
      "Ashfall Reach/Session 2.md":
        "---\nlazyCampaign:\n  type: session\n  session: 2\n  campaign: [[Nowhere]]\n---\nBody\n",
    });
    const plan = await planStrongStartImport(vault);
    const s = plan.notes.find((n) => n.path.endsWith("Session 2.md"));
    expect(s?.action).toBe("import");
    expect(s?.warnings.map((w) => w.code)).toEqual(["campaign-fallback"]);
  });

  it("skips a note whose campaign cannot be resolved among several", async () => {
    const vault = new InMemoryVault({
      "A/A.md": CAMPAIGN,
      "B/B.md": CAMPAIGN.replace("4k2j9x", "zz9"),
      "Loose/Session 3.md": "---\nlazyCampaign:\n  type: session\n  session: 3\n---\nBody\n",
    });
    const plan = await planStrongStartImport(vault);
    const s = plan.notes.find((n) => n.path === "Loose/Session 3.md");
    expect(s).toMatchObject({ action: "skip", reason: "no-campaign", added: [], bodyAdded: "" });
    expect(s?.after).toBe(s?.before);
  });

  it("skips malformed lazyCampaign values without throwing", async () => {
    const vault = new InMemoryVault({
      "a.md": "---\nlazyCampaign: oops\n---\nx\n",
      "b.md": "---\nlazyCampaign:\n  - 1\n---\nx\n",
      "c.md": "---\nlazyCampaign:\n  type: dragon\n---\nx\n",
      "d.md": "---\nlazyCampaign:\n---\nx\n",
    });
    const plan = await planStrongStartImport(vault);
    expect(plan.notes.map((n) => [n.action, n.reason])).toEqual([
      ["skip", "unknown-type"],
      ["skip", "unknown-type"],
      ["skip", "unknown-type"],
      ["skip", "unknown-type"],
    ]);
    expect(plan.notes.every((n) => n.warnings.length > 0)).toBe(true);
  });

  it("ignores notes with broken YAML, plain notes and templates", async () => {
    const vault = new InMemoryVault({
      "broken.md": "---\nlazyCampaign: [1\n---\nx\n",
      "plain.md": "# Plain\n",
      "other.md": "---\nbts-type: npc\n---\nx\n",
      "_templates/t.md": "---\nlazyCampaign:\n  type: npc\n---\nx\n",
      "image.png": "binary",
    });
    const plan = await planStrongStartImport(vault);
    expect(plan.notes).toEqual([]);
    expect(plan.ignored).toBe(3);
  });

  it("leaves a note that already has bts-type alone", async () => {
    const vault = new InMemoryVault({
      "n.md": "---\nbts-type: npc\nlazyCampaign:\n  type: npc\n---\nx\n",
    });
    const plan = await planStrongStartImport(vault);
    expect(plan.notes[0]).toMatchObject({ action: "skip", reason: "already-standard" });
  });

  it("gives two campaigns without ids distinct ids", async () => {
    const bare = "---\nlazyCampaign:\n  type: campaign\n---\nx\n";
    const plan = await planStrongStartImport(
      new InMemoryVault({ "One/Same.md": bare, "Two/Same.md": bare }),
    );
    const ids = plan.notes.map((n) => n.added.find(([k]) => k === "bts-id")?.[1]);
    expect(ids).toEqual(["same", "same-2"]);
    expect(plan.notes.every((n) => n.warnings.some((w) => w.code === "id-adjusted"))).toBe(true);
  });

  it("writes the path form of a campaign name that two notes share", async () => {
    const bare = "---\nlazyCampaign:\n  type: campaign\n---\nx\n";
    const vault = new InMemoryVault({
      "One/Same.md": bare,
      "Two/Same.md": bare,
      "One/S.md": "---\nlazyCampaign:\n  type: session\n  session: 1\n---\nx\n",
    });
    const plan = await planStrongStartImport(vault);
    const s = plan.notes.find((n) => n.path === "One/S.md");
    expect(s?.added).toContainEqual(["bts-campaign", "[[One/Same]]"]);
  });

  it("skips a note whose result would not validate", async () => {
    const vault = new InMemoryVault({
      "Ashfall Reach/Ashfall Reach.md": CAMPAIGN,
      "Ashfall Reach/Session 1.md":
        "---\ntype: foo\nlazyCampaign:\n  type: session\n  session: 1\n---\nBody\n",
    });
    const plan = await planStrongStartImport(vault);
    const s = plan.notes.find((n) => n.path.endsWith("Session 1.md"));
    expect(s).toMatchObject({
      action: "skip",
      reason: "would-not-validate",
      added: [],
      bodyAdded: "",
    });
    expect(s?.after).toBe(s?.before);
    expect(s?.warnings.some((w) => w.code === "would-not-validate")).toBe(true);
  });

  it("keeps CRLF notes and notes with no final newline byte-compatible", async () => {
    const crlf = SESSION.replace(/\n/g, "\r\n");
    const bare = SESSION.trimEnd();
    const plan = await planStrongStartImport(
      new InMemoryVault({
        "Ashfall Reach/Ashfall Reach.md": CAMPAIGN,
        "Ashfall Reach/Session 1.md": crlf,
        "Ashfall Reach/Session 2.md": bare.replace("session: 1", "session: 2"),
      }),
    );
    for (const p of plan.notes.filter((n) => n.path.includes("Session"))) {
      expect(p.action, p.path).toBe("import");
      expect(p.after.startsWith(frontmatterHead(p.before))).toBe(true);
    }
    const crlfNote = plan.notes.find((n) => n.path.endsWith("Session 1.md"));
    expect(crlfNote?.after.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("summarizes a plan", async () => {
    const vault = new InMemoryVault({
      ...THREE,
      "skip.md": "---\nlazyCampaign:\n  type: dragon\n---\nx\n",
      "plain.md": "# Plain\n",
    });
    const summary = summarizePlan(await planStrongStartImport(vault));
    expect(summary).toMatchObject({ toImport: 3, skipped: 1, ignored: 1 });
    expect(summary.byType).toEqual({ campaign: 1, npc: 1, session: 1 });
    expect(summary.warnings).toBeGreaterThan(0);
  });

  it("skips a Strong Start note that starts with a byte order mark, with a warning", async () => {
    const vault = new InMemoryVault({
      "Ashfall Reach.md": CAMPAIGN,
      "NPCs/Krek.md": `\uFEFF${NPC}`,
    });
    const plan = await planStrongStartImport(vault);
    const krek = plan.notes.find((n) => n.path === "NPCs/Krek.md");
    expect(krek?.action).toBe("skip");
    expect(krek?.reason).toBe("byte-order-mark");
    expect(krek?.warnings.map((w) => w.code)).toContain("byte-order-mark");
    expect(krek?.after).toBe(krek?.before);
  });
});
