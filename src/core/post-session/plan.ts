import type { ChangeSet } from "../edit/changes";
import type { VaultAdapter } from "../vault-adapter";
import type { CampaignContext } from "./context";
import type { Draft } from "./draft";

/**
 * Turn the DM's answers into the notes to write. Pure apart from reading notes through `vault`.
 * Placeholder: task 5 of the plan replaces this body.
 */
export function buildChangeSet(
  _vault: VaultAdapter,
  _ctx: CampaignContext,
  draft: Draft,
): Promise<ChangeSet> {
  return Promise.resolve({
    label: `Post-session: ${draft.sessionPath ?? "new session"}`,
    changes: [],
    notes: [],
  });
}
