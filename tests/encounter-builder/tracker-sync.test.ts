import { describe, expect, it } from "vitest";
import { trackerSyncWarning } from "../../src/core/encounter-builder/tracker-sync";
import { noEncounterAdvisor } from "../../src/core/encounter-builder/advisor";

describe("trackerSyncWarning", () => {
  it("says the note is still written when the plugin is not installed", () => {
    expect(trackerSyncWarning(false, null)).toBe(
      "Initiative Tracker is not installed in this vault. The note is still written.",
    );
  });

  it("warns about sync when it is installed with no settings file", () => {
    expect(trackerSyncWarning(true, null)).toMatch(/sync is not on/i);
  });

  it("warns when sync is not exactly true", () => {
    expect(trackerSyncWarning(true, JSON.stringify({ sync: false }))).toMatch(/sync is not on/i);
    expect(trackerSyncWarning(true, JSON.stringify({ sync: "true" }))).toMatch(/sync is not on/i);
  });

  it("is silent when sync is on", () => {
    expect(trackerSyncWarning(true, JSON.stringify({ sync: true }))).toBeUndefined();
  });

  it("says the setting is unknown when the file is not JSON", () => {
    expect(trackerSyncWarning(true, "{nope")).toBe(
      "Could not read Initiative Tracker's settings, so its sync setting is unknown.",
    );
  });
});

describe("noEncounterAdvisor", () => {
  it("is unavailable and suggests nothing", async () => {
    expect(noEncounterAdvisor.id).toBe("none");
    expect(noEncounterAdvisor.isAvailable()).toBe(false);
    await expect(noEncounterAdvisor.suggest({ campaign: "c", summary: "s" })).resolves.toEqual([]);
  });
});
