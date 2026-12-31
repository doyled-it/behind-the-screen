import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { noEncounterAdvisor } from "../../src/core/encounter-builder/advisor";
import BehindTheScreenPlugin from "../../src/main";
import { CampaignSuggestModal } from "../../src/ui/campaign-modal";
import { EncounterBuilderModal } from "../../src/ui/encounter-builder/builder-modal";
import { MockApp, notices, openedModals } from "../mocks/obsidian";

const root = fileURLToPath(new URL("../../template-vault/campaigns/salt-road", import.meta.url));
const SESSION_2 = "campaigns/salt-road/sessions/Session 2.md";
const NOTE = "campaigns/salt-road/encounters/Bridge Ambush.md";
const TRACKER = ".obsidian/plugins/initiative-tracker/data.json";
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

function saltRoadApp(extra: Files = {}): MockApp {
  const files: Files = { ...extra };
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

describe("encounter builder commands", () => {
  it("registers the two commands with their ids and names", async () => {
    const { commands } = await load(saltRoadApp());
    const find = (id: string) => commands.find((c) => c.id === id);
    expect(find("build-encounter")?.name).toBe("Build an encounter");
    expect(find("encounter-builder-undo")?.name).toBe("Undo last encounter build");
  });

  it("keeps every existing command id", async () => {
    const { commands } = await load(saltRoadApp());
    const ids = commands.map((c) => c.id);
    for (const id of [
      "select-campaign",
      "post-session",
      "post-session-undo",
      "pre-session",
      "pre-session-undo",
    ]) {
      expect(ids).toContain(id);
    }
  });

  it("defaults the new settings and keeps the old keys", async () => {
    const { plugin } = await load(saltRoadApp());
    expect(plugin.settings.lastEncounterBuild).toBeNull();
    expect(plugin.settings.encounterDrafts).toEqual({});
    for (const key of [
      "activeCampaignId",
      "lastPostSession",
      "postSessionDraft",
      "lastPreSession",
      "preSessionDraft",
    ]) {
      expect(plugin.settings).toHaveProperty(key);
    }
  });

  it("wires the built-in builder and a default advisor, both replaceable", async () => {
    const { plugin } = await load(saltRoadApp());
    expect(plugin.encounterBuilder.id).toBe("behind-the-screen");
    expect(plugin.encounterBuilder.isAvailable()).toBe(true);
    expect(plugin.encounterAdvisor).toBe(noEncounterAdvisor);
    const fake = { ...noEncounterAdvisor, id: "fake" };
    plugin.setEncounterAdvisor(fake);
    expect(plugin.encounterAdvisor).toBe(fake);
  });

  it("with no active campaign shows a notice and opens the selector", async () => {
    const app = new MockApp({
      "a/A.md": { text: "", frontmatter: { "bts-type": "campaign", "bts-id": "a" } },
      "b/B.md": { text: "", frontmatter: { "bts-type": "campaign", "bts-id": "b" } },
    });
    const { plugin } = await load(app);
    await plugin.runBuildEncounter();
    expect(notices.join(" ")).toMatch(/select a campaign/i);
    expect(openedModals.some((m) => m instanceof CampaignSuggestModal)).toBe(true);
    expect(openedModals.some((m) => m instanceof EncounterBuilderModal)).toBe(false);
  });

  it("opens the builder for the active campaign", async () => {
    const { plugin } = await load(saltRoadApp());
    await plugin.runBuildEncounter();
    expect(openedModals[0]).toBeInstanceOf(EncounterBuilderModal);
  });

  it("keeps one unfinished build per campaign, and null clears only that one", async () => {
    const { plugin } = await load(saltRoadApp());
    const first = { name: "Ambush" } as never;
    const second = { name: "Ford" } as never;
    await plugin.saveEncounterDraft("salt-road", first);
    await plugin.saveEncounterDraft("elsewhere", second);
    expect(plugin.settings.encounterDrafts["salt-road"]?.state).toEqual(first);
    expect(plugin.settings.encounterDrafts["salt-road"]?.campaignId).toBe("salt-road");
    expect(plugin.settings.encounterDrafts["elsewhere"]?.state).toEqual(second);
    await plugin.saveEncounterDraft("elsewhere", null);
    expect(plugin.settings.encounterDrafts["salt-road"]?.state).toEqual(first);
    expect(plugin.settings.encounterDrafts["elsewhere"]).toBeUndefined();
  });

  it("undo removes the created note and restores the session", async () => {
    const app = saltRoadApp();
    const before = app.files[SESSION_2]!.text!;
    app.files[SESSION_2]!.text = "after";
    app.files[NOTE] = { text: "note" };
    const journal = {
      at: "2026-12-31T10:00:00.000Z",
      label: "Encounter: Bridge Ambush",
      files: [
        { path: NOTE, kind: "create" as const, after: "note" },
        { path: SESSION_2, kind: "modify" as const, before, after: "after" },
      ],
    };
    const { plugin, commands } = await load(app, { lastEncounterBuild: journal });
    commands.find((c) => c.id === "encounter-builder-undo")!.callback!();
    await vi.waitFor(() => expect(app.files[SESSION_2]!.text).toBe(before));
    await vi.waitFor(() => expect(plugin.settings.lastEncounterBuild).toBeNull());
    expect(NOTE in app.files).toBe(false);
    expect(notices.join(" ")).toMatch(/Undid Encounter: Bridge Ambush/);
  });

  it("undo with nothing saved shows a notice", async () => {
    const { plugin } = await load(saltRoadApp());
    await plugin.undoLastEncounterBuild();
    expect(notices.join(" ")).toMatch(/nothing to undo/i);
  });

  describe("tracker settings", () => {
    it("warns when the sync setting is off, reading the file and never writing", async () => {
      const app = saltRoadApp({
        ".obsidian/plugins/initiative-tracker/manifest.json": { text: "{}" },
        [TRACKER]: { text: JSON.stringify({ statblock: false }) },
      });
      const before = JSON.stringify(app.files);
      const { plugin } = await load(app);
      const warning = await plugin.trackerWarning();
      expect(warning).toBeTruthy();
      expect(app.adapterWrites).toEqual([]);
      expect(JSON.stringify(app.files)).toBe(before);
    });

    it("says so when Initiative Tracker is not installed", async () => {
      const { plugin } = await load(saltRoadApp());
      expect(await plugin.trackerWarning()).toMatch(/not installed/i);
    });

    it("reports unreadable settings", async () => {
      const app = saltRoadApp({
        ".obsidian/plugins/initiative-tracker/manifest.json": { text: "{}" },
        [TRACKER]: { text: "{not json" },
      });
      const { plugin } = await load(app);
      expect(await plugin.trackerWarning()).toMatch(/could not read/i);
    });
  });
});
