import { requireApiVersion, type App } from "obsidian";
import { parseAiSettings, type AiSettings } from "../../core/ai/config";
import type { SecretStore } from "../../core/ai/keys";

const STORAGE_KEY = "bts-ai";

/** AI settings live on this device only, never in data.json, so a synced vault cannot change them. */
export function loadAiSettings(app: App): AiSettings {
  if (!requireApiVersion("1.8.7")) return parseAiSettings(null);
  return parseAiSettings(app.loadLocalStorage(STORAGE_KEY));
}

export function saveAiSettings(app: App, s: AiSettings): void {
  if (requireApiVersion("1.8.7")) app.saveLocalStorage(STORAGE_KEY, s);
}

/** Obsidian's secret storage, or null on a version that does not have it. */
export function secretStoreOf(app: App): SecretStore | null {
  if (!requireApiVersion("1.11.4")) return null;
  const store = (app as { secretStorage?: SecretStore }).secretStorage;
  return store ?? null;
}
