import type { ChangeSet } from "../edit/changes";
import type { CampaignContext } from "../post-session/context";
import type { VaultAdapter } from "../vault-adapter";
import type { PrepDraft } from "./draft";
import type { EncounterBuilder } from "./encounter-builder";

export interface PrepPlanOptions {
  /** Used only for `rate`. Defaults to `manualEncounterBuilder`. */
  builder?: EncounterBuilder;
}

/**
 * Turn the DM's answers into the notes to write. Pure apart from reading through `vault` and the
 * builder's `rate`. Idempotent: planning again after the change set is applied gives no changes.
 */
export declare function buildPrepChangeSet(
  vault: VaultAdapter,
  ctx: CampaignContext,
  draft: PrepDraft,
  opts?: PrepPlanOptions,
): Promise<ChangeSet>;
