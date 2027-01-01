import { beforeEach, describe, expect, it } from "vitest";
import BehindTheScreenPlugin from "../src/main";
import { CampaignSuggestModal } from "../src/ui/campaign-modal";
import { ObsidianVaultAdapter } from "../src/ui/obsidian-vault-adapter";
import { MockApp, MockEl, notices, openedModals } from "./mocks/obsidian";

const title = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);
const campaign = (id: string) => ({ "bts-type": "campaign", "bts-id": id });

function vaultWith(ids: string[]): MockApp {
  const files: ConstructorParameters<typeof MockApp>[0] = {
    "notes/loose.md": { frontmatter: { "bts-type": "session" } },
    "_templates/campaign.md": { frontmatter: campaign("template") },
    "img.png": {},
  };
  for (const id of ids) {
    files[`campaigns/${id}/${title(id)}.md`] = { frontmatter: campaign(id) };
  }
  return new MockApp(files);
}

async function load(app: MockApp, stored: unknown = null) {
  const plugin = new BehindTheScreenPlugin(app as never, {} as never);
  await plugin.saveData(stored);
  await plugin.onload();
  const mock = plugin as unknown as {
    commands: { id: string; name: string; callback?: () => void; hotkeys?: unknown }[];
    statusBarItems: MockEl[];
    registeredEvents: unknown[];
    loadData(): Promise<unknown>;
  };
  const bar = mock.statusBarItems[0];
  if (!bar) throw new Error("no status bar item");
  return { plugin, mock, bar };
}

const statusText = (bar: MockEl) => bar.find("bts-status-text")?.textContent;

beforeEach(() => {
  notices.length = 0;
  openedModals.length = 0;
});

describe("ObsidianVaultAdapter", () => {
  it("lists markdown files and reads through the cache", async () => {
    const app = new MockApp({ "a.md": { text: "hello" }, "b.png": {} });
    const adapter = new ObsidianVaultAdapter(app as never);
    expect(await adapter.listFiles()).toEqual(["a.md"]);
    expect(await adapter.read("a.md")).toBe("hello");
    await expect(adapter.read("gone.md")).rejects.toThrow(/gone\.md/);
  });
});

describe("plugin load", () => {
  it("registers every command with no default hotkey and one status bar item", async () => {
    const { mock } = await load(vaultWith(["alpha", "beta"]));
    expect(mock.commands.map((c) => c.id)).toEqual([
      "select-campaign",
      "import-strong-start",
      "post-session",
      "post-session-undo",
      "pre-session",
      "pre-session-undo",
      "build-encounter",
      "encounter-builder-undo",
      "export-publish-bundle",
      "set-up-intake",
      "pull-intake",
    ]);
    expect(mock.commands[1]).toMatchObject({ name: "Import from Strong Start" });
    expect(mock.commands[1]).not.toHaveProperty("hotkeys");
    expect(mock.commands[0]).toMatchObject({
      id: "select-campaign",
      name: "Select active campaign",
    });
    expect(mock.commands[0]).not.toHaveProperty("hotkeys");
    expect(mock.statusBarItems).toHaveLength(1);
  });

  it("registers metadata cache and rename events", async () => {
    const { mock } = await load(vaultWith(["alpha"]));
    expect(mock.registeredEvents.length).toBeGreaterThanOrEqual(4);
  });

  it("does not read the cache before the layout is ready", async () => {
    const app = vaultWith(["alpha"]);
    app.layoutReady = false;
    const { bar } = await load(app);
    expect(statusText(bar)).toBe("No campaign");
    app.finishLayout();
    expect(statusText(bar)).toBe("Alpha");
  });
});

describe("status bar", () => {
  it("shows No campaign for zero campaigns", async () => {
    const { bar } = await load(vaultWith([]));
    expect(statusText(bar)).toBe("No campaign");
    expect(bar.getAttribute("aria-label")).toBe("Active campaign: none");
    expect(bar.getAttribute("title")).toBe("Active campaign: none");
  });

  it("shows the only campaign without storing anything", async () => {
    const { bar, plugin } = await load(vaultWith(["alpha"]));
    expect(statusText(bar)).toBe("Alpha");
    expect(bar.getAttribute("aria-label")).toBe("Active campaign: Alpha");
    expect(bar.find("bts-status-icon")?.icon).toBe("book-open");
    expect(plugin.settings.activeCampaignId).toBeNull();
    expect(bar.getAttribute("role")).toBeNull();
  });

  it("uses the stored id with several campaigns and is clickable", async () => {
    const { bar } = await load(vaultWith(["alpha", "beta"]), { activeCampaignId: "beta" });
    expect(statusText(bar)).toBe("Beta");
    expect(bar.getAttribute("role")).toBe("button");
    expect(bar.getAttribute("tabindex")).toBe("0");
    expect(bar.hasClass("bts-status-clickable")).toBe(true);
  });

  it("shows No campaign when the stored id no longer exists", async () => {
    const { bar } = await load(vaultWith(["alpha", "beta"]), { activeCampaignId: "gone" });
    expect(statusText(bar)).toBe("No campaign");
  });

  it("refreshes when the metadata cache changes", async () => {
    const app = vaultWith(["alpha"]);
    const { bar } = await load(app);
    app.files["campaigns/beta/Beta.md"] = { frontmatter: campaign("beta") };
    app.emit("meta:changed");
    expect(bar.getAttribute("role")).toBe("button");
    delete app.files["campaigns/beta/Beta.md"];
    app.emit("meta:deleted");
    expect(bar.getAttribute("role")).toBeNull();
  });

  it("opens the selector on click and on Enter, only with several campaigns", async () => {
    const one = await load(vaultWith(["alpha"]));
    one.bar.dispatch("click");
    expect(openedModals).toHaveLength(0);

    const many = await load(vaultWith(["alpha", "beta"]));
    many.bar.dispatch("click");
    many.bar.dispatch("keydown", { key: "Enter", preventDefault: () => undefined });
    many.bar.dispatch("keydown", { key: "a", preventDefault: () => undefined });
    expect(openedModals).toHaveLength(2);
  });
});

describe("select active campaign", () => {
  it("shows a notice for one campaign instead of the modal", async () => {
    const { mock } = await load(vaultWith(["alpha"]));
    mock.commands[0]?.callback?.();
    expect(notices).toEqual(["Only one campaign: Alpha"]);
    expect(openedModals).toHaveLength(0);
  });

  it("shows a notice when there are no campaigns", async () => {
    const { mock } = await load(vaultWith([]));
    mock.commands[0]?.callback?.();
    expect(notices).toEqual(["No campaigns found in this vault"]);
  });

  it("saves the chosen campaign and updates the status bar", async () => {
    const { mock, bar, plugin } = await load(vaultWith(["alpha", "beta"]));
    mock.commands[0]?.callback?.();
    const modal = openedModals[0];
    expect(modal).toBeInstanceOf(CampaignSuggestModal);
    if (!(modal instanceof CampaignSuggestModal)) return;
    const items = modal.getItems();
    expect(items.map((c) => c.id)).toEqual(["alpha", "beta"]);
    const beta = items[1];
    if (!beta) throw new Error("no item");
    await modal.chooseCampaign(beta);
    expect(plugin.settings.activeCampaignId).toBe("beta");
    expect(await mock.loadData()).toMatchObject({ activeCampaignId: "beta" });
    expect(statusText(bar)).toBe("Beta");
  });

  it("renders name, folder and a current marker in the list", async () => {
    const { mock } = await load(vaultWith(["alpha", "beta"]), { activeCampaignId: "beta" });
    mock.commands[0]?.callback?.();
    const modal = openedModals[0] as unknown as CampaignSuggestModal;
    const items = modal.getItems();
    const render = (index: number) => {
      const el = new MockEl();
      const item = items[index];
      if (!item) throw new Error("no item");
      modal.renderSuggestion({ item, match: { score: 0, matches: [] } }, el as never);
      return el.allText();
    };
    expect(render(0)).toBe("Alpha campaigns/alpha");
    expect(render(1)).toBe("Beta Current campaigns/beta");
  });
});

describe("import from Strong Start", () => {
  const session = [
    "---",
    "lazyCampaign:",
    "  type: session",
    '  campaign: "[[Alpha]]"',
    "  session: 1",
    "---",
    "Body line.",
    "",
  ].join("\n");

  function importVault(): MockApp {
    return new MockApp({
      "campaigns/alpha/Alpha.md": {
        frontmatter: campaign("alpha"),
        text: "---\nbts-type: campaign\nbts-id: alpha\nbts-standard: 1\n---\n",
      },
      "campaigns/alpha/Session 1.md": {
        frontmatter: { lazyCampaign: { type: "session" } },
        text: session,
      },
    });
  }

  async function run(app: MockApp) {
    const { mock } = await load(app);
    const command = mock.commands.find((c) => c.id === "import-strong-start");
    command?.callback?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it("shows a notice and no modal when there are no Strong Start notes", async () => {
    await run(vaultWith(["alpha"]));
    expect(notices).toEqual(["No Strong Start notes found"]);
    expect(openedModals).toHaveLength(0);
  });

  it("opens the dry run and writes nothing until Apply", async () => {
    const app = importVault();
    await run(app);
    expect(openedModals).toHaveLength(1);
    expect(app.files["campaigns/alpha/Session 1.md"]?.text).toBe(session);
    const modal = openedModals[0] as unknown as {
      contentEl: MockEl;
    };
    const apply = modal.contentEl.children
      .flatMap((c) => c.children)
      .find((c) => c.tag === "button" && c.classes.has("mod-cta"));
    apply?.dispatch("click");
    await new Promise((resolve) => setTimeout(resolve, 0));
    const after = app.files["campaigns/alpha/Session 1.md"]?.text ?? "";
    expect(after).toContain("bts-type: session");
    expect(after.startsWith(session.slice(0, session.indexOf("---\nBody")))).toBe(true);
    expect(after).toContain("Body line.");

    openedModals.length = 0;
    app.files["campaigns/alpha/Session 1.md"] = { frontmatter: {}, text: after };
    await run(app);
    const second = openedModals[0] as unknown as { contentEl: MockEl };
    expect(second.contentEl.allText()).toContain("Nothing to import.");
  });
});
