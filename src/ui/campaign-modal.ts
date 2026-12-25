import { FuzzySuggestModal, type App, type FuzzyMatch } from "obsidian";
import type { Campaign } from "../core/campaigns";

/** A fuzzy list of campaigns. The folder is secondary text and the current one is marked. */
export class CampaignSuggestModal extends FuzzySuggestModal<Campaign> {
  constructor(
    app: App,
    private readonly campaigns: readonly Campaign[],
    private readonly activeId: string | null,
    private readonly onChoose: (campaign: Campaign) => Promise<void> | void,
  ) {
    super(app);
    this.setPlaceholder("Select a campaign");
  }

  getItems(): Campaign[] {
    return [...this.campaigns];
  }

  getItemText(campaign: Campaign): string {
    return campaign.name;
  }

  override renderSuggestion(match: FuzzyMatch<Campaign>, el: HTMLElement): void {
    const campaign = match.item;
    const title = el.createDiv({ cls: "bts-suggest-title" });
    title.createSpan({ text: campaign.name });
    if (campaign.id === this.activeId) {
      title.createSpan({ cls: "bts-suggest-current", text: "Current" });
    }
    el.createDiv({ cls: "bts-suggest-folder", text: campaign.folder });
  }

  async chooseCampaign(campaign: Campaign): Promise<void> {
    await this.onChoose(campaign);
  }

  onChooseItem(campaign: Campaign): void {
    void this.chooseCampaign(campaign);
  }
}
