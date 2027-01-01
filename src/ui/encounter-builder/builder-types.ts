import type { App } from "obsidian";
import type { Campaign } from "../../core/campaigns";
import type { Journal } from "../../core/edit/changes";
import type { WritableVault } from "../../core/edit/writable-vault";
import type { EncounterAdvisor } from "../../core/encounter-builder/advisor";
import type { BuilderState } from "../../core/encounter-builder/state";
import type { NoteEntry } from "../../core/note-index";
import type { CampaignContext } from "../../core/post-session/context";
import type { EncounterSpec } from "../../core/pre-session/encounter-builder";

export interface SavedBuild {
  campaignId: string;
  state: BuilderState;
  savedAt: string;
}

export type BuilderMode =
  | {
      kind: "write";
      vault: WritableVault;
      savedDraft: SavedBuild | null;
      onDraft(s: BuilderState | null): Promise<void>;
      onApplied(j: Journal): Promise<void>;
    }
  | {
      kind: "return";
      onDone(spec: EncounterSpec | null): void;
      /** A build kept in memory from an earlier open of this walkthrough step. */
      savedDraft?: SavedBuild | null;
      /** Keep a closed build, or clear it with null once it is used. */
      onDraft?(s: BuilderState | null): void;
    };

export interface BuilderModalOptions {
  app: App;
  ctx: CampaignContext;
  index: NoteEntry[];
  campaigns: Campaign[];
  mode: BuilderMode;
  trackerWarning?: string;
  /** Names of new encounters already in the pre-session step, which this one cannot reuse. */
  takenNames?: string[];
  advisor: EncounterAdvisor;
}

/** A saved build is JSON from disk, so check its shape before trusting it. */
export function usable(saved: SavedBuild | null, campaignId: string): BuilderState | null {
  const s = saved?.state;
  if (!saved || saved.campaignId !== campaignId || !s) return null;
  const ok = [s.party, s.monsters, s.conditions].every(Array.isArray);
  return ok && typeof s.name === "string" ? s : null;
}

/** Whether a build has anything worth keeping. */
export function hasContent(s: BuilderState): boolean {
  return (
    s.name.trim() !== "" ||
    s.notes.trim() !== "" ||
    s.monsters.length > 0 ||
    s.conditions.some(
      (c) => c.name.trim() !== "" || (c.text ?? "").trim() !== "" || c.xp !== undefined,
    )
  );
}
