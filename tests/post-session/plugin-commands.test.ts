import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BehindTheScreenPlugin from "../../src/main";
import { noModelProvider } from "../../src/core/post-session/draft-provider";
import { CampaignSuggestModal } from "../../src/ui/campaign-modal";
import { WalkthroughModal } from "../../src/ui/post-session/walkthrough-modal";
import { MockApp, notices, openedModals } from "../mocks/obsidian";

vi.mock("../../src/core/post-session/plan", () => ({
  buildChangeSet: vi.fn(() => Promise.resolve({ label: "x", changes: [], notes: [] })),
}));

const root = fileURLToPath(new URL("../../template-vault/campaigns/salt-road", import.meta.url));
const SESSION_2 = "campaigns/salt-road/sessions/Session 2.md";

type Files = ConstructorParameters<typeof MockApp>[0];

/** A rough frontmatter reader, enough for the flat keys the campaign and session notes use. */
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

describe("post-session commands", () => {
  it("registers the two commands with their ids and names", async () => {
    const { commands } = await load(saltRoadApp());
    const find = (id: string) => commands.find((c) => c.id === id);
    expect(find("post-session")?.name).toBe("Run post-session walkthrough");
    expect(find("post-session-undo")?.name).toBe("Undo last post-session walkthrough");
    expect(find("select-campaign")).toBeDefined();
  });

  it("defaults the draft provider to the no-model provider and lets it be replaced", async () => {
    const { plugin } = await load(saltRoadApp());
    expect(plugin.draftProvider).toBe(noModelProvider);
    const stub = { id: "x", isAvailable: () => true, draft: () => Promise.resolve(null) };
    plugin.setDraftProvider(stub);
    expect(plugin.draftProvider).toBe(stub);
  });

  it("with two campaigns and none active, shows a notice, opens the picker, writes nothing", async () => {
    const app = new MockApp({
      "a/A.md": { text: "", frontmatter: { "bts-type": "campaign", "bts-id": "a" } },
      "b/B.md": { text: "", frontmatter: { "bts-type": "campaign", "bts-id": "b" } },
    });
    const { plugin } = await load(app);
    await plugin.runPostSession();
    expect(notices.join(" ")).toMatch(/select a campaign/i);
    expect(openedModals[0]).toBeInstanceOf(CampaignSuggestModal);
    expect(Object.keys(app.files).sort()).toEqual(["a/A.md", "b/B.md"]);
  });

  it("opens the walkthrough for the active campaign", async () => {
    const { plugin } = await load(saltRoadApp());
    await plugin.runPostSession();
    expect(openedModals[0]).toBeInstanceOf(WalkthroughModal);
  });

  it("saves the draft under postSessionDraft and clears it with null", async () => {
    const { plugin } = await load(saltRoadApp());
    const draft = { sessionPath: "x.md", log: { gm: "a", recap: "" } };
    await plugin.saveDraft(draft);
    expect(plugin.settings.postSessionDraft?.draft).toEqual(draft);
    expect(plugin.settings.postSessionDraft?.campaignId).toBe(plugin.activeCampaign?.id);
    await plugin.saveDraft(null);
    expect(plugin.settings.postSessionDraft).toBeNull();
  });

  it("undo restores from lastPostSession and clears it", async () => {
    const app = saltRoadApp();
    const before = app.files[SESSION_2]!.text!;
    app.files[SESSION_2]!.text = "after";
    const journal = {
      at: "2026-12-25T10:00:00.000Z",
      label: "Post-session: Session 2",
      files: [{ path: SESSION_2, kind: "modify" as const, before, after: "after" }],
    };
    const { plugin, commands } = await load(app, { lastPostSession: journal });
    commands.find((c) => c.id === "post-session-undo")!.callback!();
    await vi.waitFor(() => expect(app.files[SESSION_2]!.text).toBe(before));
    await vi.waitFor(() => expect(plugin.settings.lastPostSession).toBeNull());
    expect(notices.join(" ")).toMatch(/Undid Post-session: Session 2/);
  });

  it("undo with nothing saved shows a notice", async () => {
    const { plugin } = await load(saltRoadApp());
    await plugin.undoLastPostSession();
    expect(notices.join(" ")).toMatch(/nothing to undo/i);
  });

  it("undo leaves a file edited since and names it", async () => {
    const app = saltRoadApp();
    app.files[SESSION_2]!.text = "edited later";
    const journal = {
      at: "2026-12-25T10:00:00.000Z",
      label: "Post-session: Session 2",
      files: [{ path: SESSION_2, kind: "modify" as const, before: "b", after: "after" }],
    };
    const { plugin } = await load(app, { lastPostSession: journal });
    await plugin.undoLastPostSession();
    expect(app.files[SESSION_2]!.text).toBe("edited later");
    expect(notices.join(" ")).toContain("Session 2.md");
  });
});
