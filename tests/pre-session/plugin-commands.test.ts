import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BehindTheScreenPlugin from "../../src/main";
import { manualEncounterBuilder } from "../../src/core/pre-session/encounter-builder";
import { PrepModal } from "../../src/ui/pre-session/prep-modal";
import { MockApp, notices, openedModals } from "../mocks/obsidian";

vi.mock("../../src/core/pre-session/plan", () => ({ buildPrepChangeSet: vi.fn() }));
vi.mock("../../src/core/pre-session/context", () => ({ loadPrepContext: vi.fn() }));

const root = fileURLToPath(new URL("../../template-vault/campaigns/salt-road", import.meta.url));
const SESSION_2 = "campaigns/salt-road/sessions/Session 2.md";
type Files = ConstructorParameters<typeof MockApp>[0];

function frontmatterOf(text: string): Record<string, unknown> | undefined {
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!m) return undefined;
  const out: Record<string, unknown> = {};
  for (const line of (m[1] ?? "").split("\n")) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line);
    if (kv && kv[2] !== "") out[kv[1] ?? ""] = (kv[2] ?? "").replace(/^"|"$/g, "");
  }
  return out;
}

function readTree(dir: string, prefix: string, out: Files): void {
  for (const name of readdirSync(dir)) {
    const full = `${dir}/${name}`;
    if (statSync(full).isDirectory()) readTree(full, `${prefix}${name}/`, out);
    else {
      const text = readFileSync(full, "utf8");
      out[`${prefix}${name}`] = { text, frontmatter: frontmatterOf(text) };
    }
  }
}

function saltRoadApp(): MockApp {
  const files: Files = {};
  readTree(root, "campaigns/salt-road/", files);
  return new MockApp(files);
}

async function load(app: MockApp, stored: unknown = null) {
  const plugin = new BehindTheScreenPlugin(app as never, {} as never);
  await plugin.saveData(stored);
  await plugin.onload();
  const commands = (
    plugin as unknown as { commands: { id: string; name: string; callback?: () => void }[] }
  ).commands;
  return { plugin, commands };
}

beforeEach(() => {
  notices.length = 0;
  openedModals.length = 0;
});

describe("pre-session commands", () => {
  it("registers the two commands with their ids and names", async () => {
    const { commands } = await load(saltRoadApp());
    const find = (id: string) => commands.find((c) => c.id === id);
    expect(find("pre-session")?.name).toBe("Run pre-session walkthrough");
    expect(find("pre-session-undo")?.name).toBe("Undo last pre-session walkthrough");
    expect(find("post-session")).toBeDefined();
  });

  it("defaults the settings and the builder", async () => {
    const { plugin } = await load(saltRoadApp());
    expect(plugin.settings.lastPreSession).toBeNull();
    expect(plugin.settings.preSessionDraft).toBeNull();
    expect(plugin.encounterBuilder).toBe(manualEncounterBuilder);
    const fake = { ...manualEncounterBuilder, id: "fake" };
    plugin.setEncounterBuilder(fake);
    expect(plugin.encounterBuilder).toBe(fake);
  });

  it("with no campaign shows a notice and opens no prep modal", async () => {
    const app = new MockApp({
      "a/A.md": { text: "", frontmatter: { "bts-type": "campaign", "bts-id": "a" } },
      "b/B.md": { text: "", frontmatter: { "bts-type": "campaign", "bts-id": "b" } },
    });
    const { plugin } = await load(app);
    await plugin.runPreSession();
    expect(notices.join(" ")).toMatch(/select a campaign/i);
    expect(openedModals.some((m) => m instanceof PrepModal)).toBe(false);
  });

  it("opens the prep modal for the active campaign", async () => {
    const { plugin } = await load(saltRoadApp());
    await plugin.runPreSession();
    expect(openedModals[0]).toBeInstanceOf(PrepModal);
  });

  it("saves the prep draft under preSessionDraft and clears it with null", async () => {
    const { plugin } = await load(saltRoadApp());
    const draft = { sessionPath: "x.md", strongStart: { text: "a" } };
    await plugin.savePrepDraft(draft);
    expect(plugin.settings.preSessionDraft?.draft).toEqual(draft);
    await plugin.savePrepDraft(null);
    expect(plugin.settings.preSessionDraft).toBeNull();
  });

  it("undo restores from lastPreSession and clears it", async () => {
    const app = saltRoadApp();
    const before = app.files[SESSION_2]!.text!;
    app.files[SESSION_2]!.text = "after";
    const journal = {
      at: "2026-12-31T10:00:00.000Z",
      label: "Pre-session: Session 2",
      files: [{ path: SESSION_2, kind: "modify" as const, before, after: "after" }],
    };
    const { plugin, commands } = await load(app, { lastPreSession: journal });
    commands.find((c) => c.id === "pre-session-undo")!.callback!();
    await vi.waitFor(() => expect(app.files[SESSION_2]!.text).toBe(before));
    await vi.waitFor(() => expect(plugin.settings.lastPreSession).toBeNull());
    expect(notices.join(" ")).toMatch(/Undid Pre-session: Session 2/);
  });

  it("undo keeps the journal for files edited since", async () => {
    const app = saltRoadApp();
    app.files[SESSION_2]!.text = "edited later";
    const journal = {
      at: "2026-12-31T10:00:00.000Z",
      label: "Pre-session: Session 2",
      files: [{ path: SESSION_2, kind: "modify" as const, before: "b", after: "after" }],
    };
    const { plugin } = await load(app, { lastPreSession: journal });
    await plugin.undoLastPreSession();
    expect(app.files[SESSION_2]!.text).toBe("edited later");
    expect(plugin.settings.lastPreSession?.files).toHaveLength(1);
    expect(notices.join(" ")).toContain("Session 2.md");
  });

  it("undo with nothing saved shows a notice", async () => {
    const { plugin } = await load(saltRoadApp());
    await plugin.undoLastPreSession();
    expect(notices.join(" ")).toMatch(/nothing to undo/i);
  });
});
