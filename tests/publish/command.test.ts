import { beforeEach, describe, expect, it, vi } from "vitest";
import BehindTheScreenPlugin from "../../src/main";
import {
  buildExport,
  bundleFileName,
  formatReport,
  serializeBundle,
} from "../../src/core/publish/export";
import { ObsidianVaultAdapter } from "../../src/ui/obsidian-vault-adapter";
import { PublishConfirmModal } from "../../src/ui/publish-modal";
import { runPublishExport } from "../../src/ui/publish-command";
import { MockApp, MockEl, notices, openedModals } from "../mocks/obsidian";

const campaignNote = (extra: Record<string, unknown> = {}) => ({
  text: `---\nbts-type: campaign\nbts-id: lantern-coast\nbts-publish: ${extra["bts-publish"] === false ? "false" : "true"}\n---\nThe pitch.\n`,
  frontmatter: { "bts-type": "campaign", "bts-id": "lantern-coast", "bts-publish": true, ...extra },
});

function app(note = campaignNote()): MockApp {
  return new MockApp({
    "campaigns/lantern-coast/Lantern Coast.md": note,
    "campaigns/lantern-coast/Recap.md": {
      text: "---\nbts-type: session\nbts-session: 1\nbts-campaign: lantern-coast\nbts-visibility: players\n---\nShown.\n",
      frontmatter: {
        "bts-type": "session",
        "bts-session": 1,
        "bts-campaign": "lantern-coast",
        "bts-visibility": "players",
      },
    },
  });
}

async function plugin(a: MockApp) {
  const p = new BehindTheScreenPlugin(a as never, {} as never);
  await p.onload();
  return p;
}

const asMock = (modal: unknown) => modal as { contentEl: MockEl; titleEl: MockEl; opened: boolean };

const button = (modal: unknown, text: string): MockEl => {
  const hit = asMock(modal)
    .contentEl.allButtons()
    .find((b) => b.textContent === text);
  if (!hit) throw new Error(`no ${text} button`);
  return hit;
};

beforeEach(() => {
  notices.length = 0;
  openedModals.length = 0;
});

describe("export command", () => {
  it("asks for a campaign when none is active", async () => {
    const save = vi.fn();
    await runPublishExport(app() as never, null, save);
    expect(notices).toEqual(["Select a campaign first, then export again."]);
    expect(openedModals).toHaveLength(0);
    expect(save).not.toHaveBeenCalled();
  });

  it("names bts-publish: true when the campaign has not opted in", async () => {
    const save = vi.fn();
    const a = app(campaignNote({ "bts-publish": false }));
    const p = await plugin(a);
    await runPublishExport(a as never, p.activeCampaign, save);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("bts-publish: true");
    expect(openedModals).toHaveLength(0);
    expect(save).not.toHaveBeenCalled();
  });

  it("gives a one-line reason for a missing id", async () => {
    const save = vi.fn();
    const a = app({
      text: "---\nbts-type: campaign\nbts-publish: true\n---\n",
      frontmatter: { "bts-type": "campaign", "bts-publish": true } as never,
    });
    const p = await plugin(a);
    await runPublishExport(a as never, p.activeCampaign, save);
    expect(notices[0]).toMatch(/bts-id/);
    expect(notices[0]).not.toContain("\n");
    expect(openedModals).toHaveLength(0);
  });

  it("opens the modal with the report and the campaign name", async () => {
    const a = app();
    const p = await plugin(a);
    await runPublishExport(a as never, p.activeCampaign, vi.fn());
    const modal = openedModals[0];
    expect(modal).toBeInstanceOf(PublishConfirmModal);
    if (!(modal instanceof PublishConfirmModal)) return;
    const el = asMock(modal);
    const { report } = await buildExport(
      new ObsidianVaultAdapter(a as never),
      p.activeCampaign!.path,
    );
    expect(el.contentEl.find("bts-publish-report")?.textContent).toBe(formatReport(report));
    expect(el.titleEl.textContent).toBe("Lantern Coast");
    expect(button(modal, "Export").hasClass("mod-cta")).toBe(true);
  });

  it("never saves on Cancel", async () => {
    const save = vi.fn();
    const a = app();
    const p = await plugin(a);
    await runPublishExport(a as never, p.activeCampaign, save);
    const modal = openedModals[0] as unknown;
    button(modal, "Cancel").dispatch("click");
    expect(save).not.toHaveBeenCalled();
    expect(asMock(modal).opened).toBe(false);
    expect(notices).toEqual([]);
  });

  it("saves the serialised bundle once on Export and says where it went", async () => {
    const save = vi.fn();
    const a = app();
    const p = await plugin(a);
    await runPublishExport(a as never, p.activeCampaign, save);
    const modal = openedModals[0] as unknown;
    button(modal, "Export").dispatch("click");
    const { bundle } = await buildExport(
      new ObsidianVaultAdapter(a as never),
      p.activeCampaign!.path,
    );
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("lantern-coast.bundle.json", serializeBundle(bundle!));
    expect(bundleFileName(bundle!)).toBe("lantern-coast.bundle.json");
    expect(notices).toEqual(["Saved lantern-coast.bundle.json to your downloads"]);
    expect(asMock(modal).opened).toBe(false);
  });

  it("is wired to the command and writes nothing to the vault", async () => {
    const a = app();
    const before = JSON.stringify(a.files);
    const p = await plugin(a);
    const mock = p as unknown as { commands: { id: string; callback?: () => void }[] };
    mock.commands.find((c) => c.id === "export-publish-bundle")?.callback?.();
    await vi.waitFor(() => expect(openedModals).toHaveLength(1));
    expect(JSON.stringify(a.files)).toBe(before);
  });
});
