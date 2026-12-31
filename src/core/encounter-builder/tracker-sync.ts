import { checkInitiativeTrackerSettings } from "../validator";

/**
 * A warning about Initiative Tracker's sync with Fantasy Statblocks, or undefined when all is well.
 * `installed` is whether the plugin is installed; `settingsText` is its `data.json`, or null when
 * there is none. Pure: the caller reads the file.
 */
export function trackerSyncWarning(
  installed: boolean,
  settingsText: string | null,
): string | undefined {
  if (settingsText === null) {
    if (!installed) {
      return "Initiative Tracker is not installed in this vault. The note is still written.";
    }
    return checkInitiativeTrackerSettings({})[0]?.message;
  }
  let json: unknown;
  try {
    json = JSON.parse(settingsText);
  } catch {
    return "Could not read Initiative Tracker's settings, so its sync setting is unknown.";
  }
  return checkInitiativeTrackerSettings(json)[0]?.message;
}
