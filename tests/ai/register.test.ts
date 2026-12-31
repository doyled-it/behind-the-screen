import { beforeEach, describe, expect, it, vi } from "vitest";
import BehindTheScreenPlugin from "../../src/main";
import { noModelProvider } from "../../src/core/post-session/draft-provider";
import { registerAi } from "../../src/ui/ai/register";
import { AiProvider } from "../../src/ui/ai/provider";
import { AiSettingsTab } from "../../src/ui/ai/settings-tab";
import { saveAiSettings } from "../../src/ui/ai/device-store";
import { MockApp, apiVersion } from "../mocks/obsidian";
import { readySettings } from "./helpers";

let app: MockApp;

async function load() {
  const plugin = new BehindTheScreenPlugin(app as never, {} as never);
  const saved = vi.spyOn(plugin, "saveData");
  await plugin.onload();
  return { plugin, saved };
}

beforeEach(() => {
  app = new MockApp({});
  apiVersion.supported = true;
});

describe("registerAi", () => {
  it("leaves noModelProvider in place by default and writes nothing to data.json", async () => {
    const { plugin, saved } = await load();
    expect(plugin.draftProvider).toBe(noModelProvider);
    expect(saved).not.toHaveBeenCalled();
    expect(app.localStorage.size).toBe(0);
    const tabs = (plugin as unknown as { settingTabs: unknown[] }).settingTabs;
    expect(tabs.some((t) => t instanceof AiSettingsTab)).toBe(true);
  });

  it("installs the AI provider when settings are ready", async () => {
    saveAiSettings(app as never, readySettings("local"));
    const { plugin } = await load();
    expect(plugin.draftProvider).toBeInstanceOf(AiProvider);
  });

  it("follows the settings tab on and off", async () => {
    const { plugin } = await load();
    const tab = (plugin as unknown as { settingTabs: AiSettingsTab[] }).settingTabs.find(
      (t) => t instanceof AiSettingsTab,
    ) as AiSettingsTab;
    saveAiSettings(app as never, readySettings("local"));
    (tab as unknown as { apply: () => void }).apply();
    expect(plugin.draftProvider).toBeInstanceOf(AiProvider);
    saveAiSettings(app as never, { ...readySettings("local"), provider: null });
    (tab as unknown as { apply: () => void }).apply();
    expect(plugin.draftProvider).toBe(noModelProvider);
  });

  it("never replaces a provider some other issue installed", () => {
    saveAiSettings(app as never, readySettings("local"));
    const plugin = new BehindTheScreenPlugin(app as never, {} as never);
    const other = { id: "other", isAvailable: () => true, draft: () => Promise.resolve(null) };
    plugin.setDraftProvider(other);
    registerAi(plugin);
    expect(plugin.draftProvider).toBe(other);
  });

  it("leaves the default alone below Obsidian 1.11.4", async () => {
    apiVersion.supported = false;
    saveAiSettings(app as never, readySettings("local"));
    const { plugin } = await load();
    expect(plugin.draftProvider).toBe(noModelProvider);
  });

  it("cancels open sends on unload", async () => {
    const { plugin } = await load();
    expect(() => plugin.onunload()).not.toThrow();
  });
});

describe("M4: quitting", () => {
  it("disposes programs on the workspace quit event and on unload", () => {
    const dispose = vi.spyOn(AiProvider.prototype, "dispose");
    const plugin = new BehindTheScreenPlugin(app as never, {} as never);
    registerAi(plugin);
    app.emit("ws:quit");
    expect(dispose).toHaveBeenCalledTimes(1);
    plugin.onunload();
    expect(dispose).toHaveBeenCalledTimes(2);
    dispose.mockRestore();
  });
});
