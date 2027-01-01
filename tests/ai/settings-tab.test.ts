import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiSettingsTab } from "../../src/ui/ai/settings-tab";
import { loadAiSettings, saveAiSettings } from "../../src/ui/ai/device-store";
import { readKey } from "../../src/core/ai/keys";
import { MockApp, Platform, apiVersion, notices, type MockEl } from "../mocks/obsidian";
import { settingNamed } from "./helpers";

let app: MockApp;
let apply: ReturnType<typeof vi.fn<() => void>>;

function tab(): AiSettingsTab {
  const t = new AiSettingsTab(app as never, {} as never, apply);
  t.display();
  return t;
}
const root = (t: AiSettingsTab) => t.containerEl as unknown as MockEl;
const dropdown = (t: AiSettingsTab) =>
  settingNamed(root(t), "AI drafting").findTag("select")[0] as MockEl;
function choose(el: MockEl, value: string) {
  el.value = value;
  el.dispatch("change");
}
function type(el: MockEl, value: string) {
  el.enter(value);
}

beforeEach(() => {
  app = new MockApp({});
  apply = vi.fn();
  notices.length = 0;
  apiVersion.supported = true;
  Platform.isDesktopApp = true;
});

describe("AI settings tab", () => {
  it("shows one dropdown and an explanation when off, and no other control", () => {
    const t = tab();
    expect(root(t).findTag("select")).toHaveLength(1);
    expect(root(t).findTag("input")).toHaveLength(0);
    expect(root(t).allText()).toContain("Nothing is sent");
  });

  it("says to update below 1.11.4 and offers nothing else", () => {
    apiVersion.supported = false;
    const t = tab();
    expect(root(t).allText()).toContain("Update Obsidian to 1.11.4 or later");
    expect(root(t).findTag("select")).toHaveLength(0);
  });

  it("offers no CLI providers on mobile", () => {
    Platform.isDesktopApp = false;
    const labels = dropdown(tab())
      .findTag("option")
      .map((o) => o.textContent);
    expect(labels).toEqual(["Off", "Anthropic API", "OpenAI-compatible API", "Local model"]);
  });

  it("offers the CLI providers on desktop", () => {
    const labels = dropdown(tab())
      .findTag("option")
      .map((o) => o.textContent);
    expect(labels).toEqual([
      "Off",
      "Anthropic API",
      "OpenAI-compatible API",
      "Local model",
      "Claude Code",
      "Pi",
    ]);
  });

  it("stores provider and consent on the device and calls apply", () => {
    const t = tab();
    choose(dropdown(t), "local");
    expect(loadAiSettings(app as never).provider).toBe("local");
    expect(apply).toHaveBeenCalled();
    // Model is empty, so consent is blocked and says why.
    const consent = settingNamed(root(t), "Send my notes there").findTag("input")[0] as MockEl;
    expect(consent.disabled).toBe(true);
    expect(root(t).allText()).toContain("A model name is needed.");
    type(settingNamed(root(t), "Model").findTag("input")[0] as MockEl, "tiny");
    const consent2 = settingNamed(root(t), "Send my notes there").findTag("input")[0] as MockEl;
    expect(consent2.disabled).toBe(false);
    consent2.click();
    expect(loadAiSettings(app as never).providers.local.consent).toContain(
      "local|http://localhost",
    );
    expect(app.files).toEqual({});
  });

  it("lapses consent when the address changes", () => {
    const t = tab();
    choose(dropdown(t), "local");
    type(settingNamed(root(t), "Model").findTag("input")[0] as MockEl, "tiny");
    (settingNamed(root(t), "Send my notes there").findTag("input")[0] as MockEl).click();
    type(
      settingNamed(root(t), "Base URL").findTag("input")[0] as MockEl,
      "http://127.0.0.1:1234/v1",
    );
    expect(
      (settingNamed(root(t), "Send my notes there").findTag("input")[0] as MockEl).checked,
    ).toBe(false);
  });

  it("shows the destination line", () => {
    const t = tab();
    choose(dropdown(t), "anthropic");
    expect(root(t).allText()).toContain("Your notes are sent to https://api.anthropic.com.");
  });

  it("offers the plain-http toggle only for a non-loopback http address", () => {
    const t = tab();
    choose(dropdown(t), "local");
    expect(root(t).allText()).not.toContain("Allow unencrypted connection");
    type(
      settingNamed(root(t), "Base URL").findTag("input")[0] as MockEl,
      "http://lan-box.example:1234/v1",
    );
    expect(root(t).allText()).toContain("Allow unencrypted connection");
    expect(root(t).allText()).toContain("unencrypted");
    (settingNamed(root(t), "Allow unencrypted connection").findTag("input")[0] as MockEl).click();
    expect(loadAiSettings(app as never).allowedHttp).toEqual(["http://lan-box.example:1234"]);
  });

  it("saves a key for the address, never shows it, and removes it", () => {
    const t = tab();
    choose(dropdown(t), "anthropic");
    const keySetting = settingNamed(root(t), "API key");
    const input = keySetting.findTag("input")[0] as MockEl;
    expect(input.type).toBe("password");
    expect(input.value).toBe("");
    type(input, "sk-test-secret-1\n");
    const buttons = keySetting.findTag("button");
    (buttons.find((b) => b.textContent === "Save key") as MockEl).click();
    expect(readKey(app.secretStorage, "anthropic", "https://api.anthropic.com")).toBe(
      "sk-test-secret-1",
    );
    expect(root(t).allText()).not.toContain("sk-test-secret-1");
    for (const el of root(t).findTag("input")) expect(el.value).not.toContain("sk-test-secret-1");
    expect(root(t).allText()).toContain("A key is saved for this address.");
    expect(root(t).allText()).toContain("Other plugins can read saved secrets.");
    expect(JSON.stringify(app.localStorage.get("bts-ai"))).not.toContain("sk-test-secret-1");
    (buttons.find((b) => b.textContent === "Remove key") as MockEl).click();
    expect(readKey(app.secretStorage, "anthropic", "https://api.anthropic.com")).toBeNull();
    expect(root(t).allText()).toContain("No key is saved for this address.");
  });

  it("I5: applies the settings after a key is saved or removed", () => {
    const t = tab();
    choose(dropdown(t), "anthropic");
    const keySetting = settingNamed(root(t), "API key");
    type(keySetting.findTag("input")[0] as MockEl, "sk-test-secret-2");
    apply.mockClear();
    const buttons = keySetting.findTag("button");
    (buttons.find((b) => b.textContent === "Save key") as MockEl).click();
    expect(apply).toHaveBeenCalledTimes(1);
    apply.mockClear();
    (buttons.find((b) => b.textContent === "Remove key") as MockEl).click();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("refuses a key with a space inside, with a plain notice", () => {
    const t = tab();
    choose(dropdown(t), "anthropic");
    const keySetting = settingNamed(root(t), "API key");
    type(keySetting.findTag("input")[0] as MockEl, "sk-test bad");
    (keySetting.findTag("button").find((b) => b.textContent === "Save key") as MockEl).click();
    expect(notices.at(-1)).not.toContain("sk-test");
    expect(readKey(app.secretStorage, "anthropic", "https://api.anthropic.com")).toBeNull();
  });

  it("shows program and model for a CLI provider and no key field", () => {
    const t = tab();
    choose(dropdown(t), "pi");
    expect(root(t).allText()).toContain("Program");
    expect(root(t).allText()).not.toContain("API key");
    expect(root(t).allText()).toContain("which sends them to the model provider set up in Pi");
  });

  it("clamps the timeout", () => {
    const t = tab();
    choose(dropdown(t), "local");
    type(settingNamed(root(t), "Timeout in seconds").findTag("input")[0] as MockEl, "99999");
    expect(loadAiSettings(app as never).timeoutSeconds).toBe(900);
  });

  it("keeps settings out of a fresh store until something changes", () => {
    tab();
    expect(app.localStorage.size).toBe(0);
    saveAiSettings(app as never, loadAiSettings(app as never));
    expect(app.localStorage.size).toBe(1);
  });
});
