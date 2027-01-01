import { Notice, type App } from "obsidian";
import type { Campaign } from "../core/campaigns";
import {
  buildExport,
  bundleFileName,
  formatReport,
  serializeBundle,
  type Refusal,
} from "../core/publish/export";
import { saveTextFile } from "./download";
import { ObsidianVaultAdapter } from "./obsidian-vault-adapter";
import { PublishConfirmModal } from "./publish-modal";

const REFUSAL_NOTICE: Record<Refusal, string> = {
  "no-campaign": "Nothing exported: the campaign note was not found.",
  "not-opted-in":
    "Nothing exported: add bts-publish: true to the campaign note's frontmatter to publish it.",
  "missing-id": "Nothing exported: the campaign note needs a bts-id written as a lowercase slug.",
  "duplicate-id": "Nothing exported: another campaign note has the same bts-id.",
  "unsafe-name": "Nothing exported: the campaign note's file name cannot be published. Rename it.",
};

export type Saver = (fileName: string, text: string) => void;

/** Build the bundle for the active campaign and ask for confirmation. Reads only; never writes the vault. */
export async function runPublishExport(
  app: App,
  campaign: Campaign | null,
  save: Saver = saveTextFile,
): Promise<void> {
  if (!campaign) {
    new Notice("Select a campaign first, then export again.");
    return;
  }
  const { bundle, report } = await buildExport(new ObsidianVaultAdapter(app), campaign.path);
  if (!bundle) {
    new Notice(REFUSAL_NOTICE[report.refusal ?? "no-campaign"]);
    return;
  }
  new PublishConfirmModal(app, campaign.name, formatReport(report), () => {
    const name = bundleFileName(bundle);
    save(name, serializeBundle(bundle));
    new Notice(`Saved ${name} to your downloads`);
  }).open();
}
