import type { App } from "obsidian";
import type { Campaign } from "../../core/campaigns";
import type { EncounterAdvisor } from "../../core/encounter-builder/advisor";
import { rateSpec } from "../../core/encounter-builder/builder-rating";
import { creatureCatalog } from "../../core/encounter-builder/catalog";
import { partyFromContext } from "../../core/encounter-builder/state";
import type { NoteEntry } from "../../core/note-index";
import { buildContext } from "../../core/post-session/context";
import type { EncounterBuilder, EncounterSpec } from "../../core/pre-session/encounter-builder";
import { EncounterBuilderModal } from "./builder-modal";
import type { SavedBuild } from "./builder-types";

export interface EncounterBuilderDeps {
  app: App;
  index(): NoteEntry[];
  campaigns(): Campaign[];
  activeCampaign(): Campaign | null;
  trackerWarning(): Promise<string | undefined>;
  advisor(): EncounterAdvisor;
}

/** The pre-session walkthrough's builder: opens the screen and rates any spec. */
export function createEncounterBuilder(deps: EncounterBuilderDeps): EncounterBuilder {
  // A build the DM closed or cancelled, per campaign and session, offered again on the next open.
  const kept = new Map<string, SavedBuild>();
  return {
    id: "behind-the-screen",
    label: "Open encounter builder",
    isAvailable: () => true,
    async build(request, signal): Promise<EncounterSpec | null> {
      const campaign = deps.activeCampaign();
      if (!campaign || signal?.aborted) return null;
      const index = deps.index();
      const campaigns = deps.campaigns();
      const ctx = buildContext(index, campaign, campaigns);
      const trackerWarning = await deps.trackerWarning();
      const key = `${campaign.id}\n${request.session.number}\n${request.session.name}`;
      return new Promise((resolve) => {
        const modal = new EncounterBuilderModal({
          app: deps.app,
          ctx,
          index,
          campaigns,
          mode: {
            kind: "return",
            onDone: resolve,
            savedDraft: kept.get(key) ?? null,
            onDraft: (state) => {
              if (state) {
                kept.set(key, {
                  campaignId: campaign.id,
                  state,
                  savedAt: new Date().toISOString(),
                });
              } else {
                kept.delete(key);
              }
            },
          },
          advisor: deps.advisor(),
          ...(request.takenNames !== undefined && { takenNames: request.takenNames }),
          ...(trackerWarning !== undefined && { trackerWarning }),
        });
        signal?.addEventListener("abort", () => modal.close());
        modal.open();
      });
    },
    rate(spec, { campaign: name }) {
      const active = deps.activeCampaign();
      const campaigns = deps.campaigns();
      const campaign = active?.name === name ? active : campaigns.find((c) => c.name === name);
      if (!campaign) return Promise.resolve(null);
      const index = deps.index();
      const ctx = buildContext(index, campaign, campaigns);
      const catalog = creatureCatalog(index, campaign, campaigns);
      return Promise.resolve(rateSpec(spec, partyFromContext(ctx), catalog));
    },
  };
}
