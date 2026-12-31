import type BehindTheScreenPlugin from "../../main";
import { noModelProvider } from "../../core/post-session/draft-provider";
import { AiProvider, readinessOf, type AiDeps } from "./provider";
import { loadAiSettings } from "./device-store";
import { AiSettingsTab } from "./settings-tab";

/**
 * Adds the AI settings tab and keeps `plugin.draftProvider` in step with the settings. Only the
 * built-in provider or this one is ever replaced.
 */
export function registerAi(plugin: BehindTheScreenPlugin, deps?: AiDeps): void {
  const provider = new AiProvider(plugin.app, deps);
  const apply = (): void => {
    const ready = readinessOf(plugin.app, loadAiSettings(plugin.app)).ready;
    if (ready && plugin.draftProvider === noModelProvider) plugin.setDraftProvider(provider);
    else if (!ready && plugin.draftProvider === provider) plugin.setDraftProvider(noModelProvider);
  };
  plugin.addSettingTab(new AiSettingsTab(plugin.app, plugin, apply));
  plugin.register(() => provider.dispose());
  plugin.registerEvent(plugin.app.workspace.on("quit", () => provider.dispose()));
  apply();
}
