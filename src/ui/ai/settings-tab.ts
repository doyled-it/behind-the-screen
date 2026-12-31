import { Notice, Platform, PluginSettingTab, Setting, type App, type Plugin } from "obsidian";
import {
  isCliProvider,
  type AiSettings,
  type HttpProviderId,
  type ProviderId,
  type ProviderSettings,
} from "../../core/ai/config";
import { destinationOf, hasConsent, withConsent } from "../../core/ai/consent";
import { parseBaseUrl } from "../../core/ai/endpoint";
import { clearKey, readKey, writeKey } from "../../core/ai/keys";
import { loadAiSettings, saveAiSettings, secretStoreOf } from "./device-store";

const HTTP_CHOICES: [ProviderId, string][] = [
  ["anthropic", "Anthropic API"],
  ["openai", "OpenAI-compatible API"],
  ["local", "Local model"],
];
const CLI_CHOICES: [ProviderId, string][] = [
  ["claude-code", "Claude Code"],
  ["pi", "Pi"],
];

export class AiSettingsTab extends PluginSettingTab {
  constructor(
    app: App,
    plugin: Plugin,
    /** Called after every change, so the walkthroughs see the new provider. */
    private readonly apply: () => void,
  ) {
    super(app, plugin);
  }

  private settings(): AiSettings {
    return loadAiSettings(this.app);
  }

  private change(change: (s: AiSettings) => AiSettings): AiSettings {
    const next = change(this.settings());
    saveAiSettings(this.app, next);
    this.apply();
    return next;
  }

  private updateProvider(id: ProviderId, patch: Partial<ProviderSettings>): AiSettings {
    return this.change((s) => ({
      ...s,
      providers: { ...s.providers, [id]: { ...s.providers[id], ...patch } },
    }));
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl).setName("Optional AI").setHeading();

    const store = secretStoreOf(this.app);
    if (store === null) {
      containerEl.createEl("p", {
        text: "Update Obsidian to 1.11.4 or later to use AI drafting. Everything else works as before.",
      });
      return;
    }

    const current = this.settings();
    new Setting(containerEl)
      .setName("AI drafting")
      .setDesc("Choose who writes drafts for the walkthroughs. Off by default.")
      .addDropdown((d) => {
        d.addOption("", "Off");
        const choices = Platform.isDesktopApp ? [...HTTP_CHOICES, ...CLI_CHOICES] : HTTP_CHOICES;
        for (const [id, label] of choices) d.addOption(id, label);
        d.setValue(current.provider ?? "");
        d.onChange((v) => {
          const id = (v === "" ? null : v) as ProviderId | null;
          this.change((s) => ({ ...s, provider: id }));
          this.display();
        });
      });

    const id = current.provider;
    if (id === null) {
      containerEl.createEl("p", {
        cls: "bts-ai-note",
        text: "Nothing is sent anywhere while this is off. When you turn it on, each draft shows you everything it will send, and nothing goes until you press Send.",
      });
      return;
    }

    let keyDesc: HTMLElement | null = null;
    const refreshKeyDesc = () => {
      if (!keyDesc || isCliProvider(id)) return;
      keyDesc.setText(this.keyDescription(id));
    };
    let dynamic: HTMLElement | null = null;
    const redraw = () => {
      if (dynamic) this.drawDestination(dynamic, id);
      refreshKeyDesc();
    };

    const p = current.providers[id];
    if (isCliProvider(id)) {
      new Setting(containerEl)
        .setName("Program")
        .setDesc("Leave blank to find it automatically, or give a name or a full path.")
        .addText((t) =>
          t.setValue(p.program).onChange((v) => {
            this.updateProvider(id, { program: v.trim() });
            redraw();
          }),
        );
    } else {
      new Setting(containerEl).setName("Base URL").addText((t) =>
        t.setValue(p.baseUrl).onChange((v) => {
          this.updateProvider(id, { baseUrl: v.trim() });
          redraw();
        }),
      );
    }
    new Setting(containerEl)
      .setName("Model")
      .setDesc(id === "pi" ? "Optional. Use provider/model." : "")
      .addText((t) =>
        t.setValue(p.model).onChange((v) => {
          this.updateProvider(id, { model: v.trim() });
          redraw();
        }),
      );

    if (!isCliProvider(id)) {
      const keySetting = new Setting(containerEl).setName("API key");
      keyDesc = keySetting.descEl;
      let input: HTMLInputElement | null = null;
      keySetting.addText((t) => {
        t.inputEl.type = "password";
        t.inputEl.setAttribute("autocomplete", "off");
        t.setPlaceholder(id === "local" ? "Optional" : "Paste a key");
        input = t.inputEl;
      });
      keySetting.addButton((b) =>
        b.setButtonText("Save key").onClick(() => {
          const ep = parseBaseUrl(this.settings().providers[id].baseUrl);
          if (!ep.ok) {
            new Notice(ep.reason);
            return;
          }
          try {
            writeKey(store, id, ep.origin, input?.value ?? "");
          } catch (e) {
            new Notice(e instanceof Error ? e.message : "The key could not be saved.");
            return;
          }
          if (input) input.value = "";
          redraw();
          this.apply();
        }),
      );
      keySetting.addButton((b) =>
        b.setButtonText("Remove key").onClick(() => {
          clearKey(store, id);
          redraw();
          this.apply();
        }),
      );
    }

    // Everything that depends on the address sits in one container that is redrawn on each change.
    dynamic = containerEl.createDiv({ cls: "bts-ai-dynamic" });
    redraw();

    new Setting(containerEl)
      .setName("Timeout in seconds")
      .setDesc("How long to wait for an answer. 10 to 900.")
      .addText((t) =>
        t.setValue(String(current.timeoutSeconds)).onChange((v) => {
          const n = Number(v);
          if (!Number.isFinite(n) || v.trim() === "") return;
          this.change((s) => ({
            ...s,
            timeoutSeconds: Math.min(900, Math.max(10, Math.round(n))),
          }));
        }),
      );
  }

  private keyDescription(id: HttpProviderId): string {
    const store = secretStoreOf(this.app);
    const ep = parseBaseUrl(this.settings().providers[id].baseUrl);
    const saved = store !== null && ep.ok && readKey(store, id, ep.origin) !== null;
    return `${saved ? "A key is saved for this address." : "No key is saved for this address."} Other plugins can read saved secrets. A key is never shown again.`;
  }

  private drawDestination(el: HTMLElement, id: ProviderId): void {
    el.empty();
    const s = this.settings();
    const dest = destinationOf(s, id);

    if (!isCliProvider(id)) {
      const ep = parseBaseUrl(s.providers[id].baseUrl);
      if (ep.ok && ep.plain && !ep.loopback) {
        new Setting(el)
          .setName("Allow unencrypted connection")
          .setDesc(
            `Your notes and key would travel unencrypted to ${ep.origin}. Allow this only on a network you trust.`,
          )
          .addToggle((t) =>
            t.setValue(s.allowedHttp.includes(ep.origin)).onChange((on) => {
              this.change((cur) => ({
                ...cur,
                allowedHttp: on
                  ? [...new Set([...cur.allowedHttp, ep.origin])]
                  : cur.allowedHttp.filter((o) => o !== ep.origin),
              }));
              this.drawDestination(el, id);
            }),
          );
      }
    }

    el.createEl("p", {
      cls: "bts-ai-destination",
      text: dest.problem ?? dest.description,
    });
    new Setting(el)
      .setName("Send my notes there")
      .setDesc(
        dest.problem ??
          "Drafts are only offered while this is on. It lapses if the destination changes.",
      )
      .addToggle((t) => {
        t.setValue(hasConsent(s, id)).setDisabled(dest.problem !== null);
        t.onChange((on) => {
          this.change((cur) => withConsent(cur, id, on));
          this.drawDestination(el, id);
        });
      });
  }
}
