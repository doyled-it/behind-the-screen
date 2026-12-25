import { Notice, Plugin, debounce } from "obsidian";
import { findCampaigns, getActiveCampaign, type Campaign } from "./core/campaigns";
import { applyImportPlan, planStrongStartImport } from "./core/import/strong-start";
import { CampaignSuggestModal } from "./ui/campaign-modal";
import { indexFromMetadataCache, ObsidianWritableVault } from "./ui/obsidian-vault-adapter";
import { StrongStartImportModal } from "./ui/strong-start-import-modal";
import { renderStatus } from "./ui/status-bar";

export interface BehindTheScreenSettings {
  activeCampaignId: string | null;
}

export const DEFAULT_SETTINGS: BehindTheScreenSettings = {
  activeCampaignId: null,
};

export default class BehindTheScreenPlugin extends Plugin {
  override settings: BehindTheScreenSettings = { ...DEFAULT_SETTINGS };
  campaigns: Campaign[] = [];
  private statusEl: HTMLElement | null = null;

  override async onload(): Promise<void> {
    await this.loadSettings();

    this.addCommand({
      id: "select-campaign",
      name: "Select active campaign",
      callback: () => this.openSelector(),
    });

    this.addCommand({
      id: "import-strong-start",
      name: "Import from Strong Start",
      callback: () => void this.openStrongStartImport(),
    });

    const status = this.addStatusBarItem();
    this.statusEl = status;
    this.registerDomEvent(status, "click", () => this.openSelectorIfSeveral());
    this.registerDomEvent(status, "keydown", (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      this.openSelectorIfSeveral();
    });
    this.render();

    // The metadata cache is empty until it has resolved, so wait for the layout first.
    const refresh = debounce(() => this.refresh(), 500, true);
    this.registerEvent(this.app.metadataCache.on("resolved", refresh));
    this.registerEvent(this.app.metadataCache.on("changed", refresh));
    this.registerEvent(this.app.metadataCache.on("deleted", refresh));
    this.registerEvent(this.app.vault.on("rename", refresh));
    this.app.workspace.onLayoutReady(() => this.refresh());
  }

  async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<BehindTheScreenSettings> | null;
    this.settings = { ...DEFAULT_SETTINGS, ...saved };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  /** The active campaign, or null when none is chosen or the chosen one is gone. */
  get activeCampaign(): Campaign | null {
    return getActiveCampaign(this.campaigns, this.settings.activeCampaignId);
  }

  refresh(): void {
    this.campaigns = findCampaigns(indexFromMetadataCache(this.app));
    this.render();
  }

  private render(): void {
    if (this.statusEl) renderStatus(this.statusEl, this.activeCampaign, this.campaigns.length > 1);
  }

  private openSelectorIfSeveral(): void {
    if (this.campaigns.length > 1) this.openSelector();
  }

  openSelector(): void {
    const [first] = this.campaigns;
    if (!first) {
      new Notice("No campaigns found in this vault");
    } else if (this.campaigns.length === 1) {
      new Notice(`Only one campaign: ${first.name}`);
    } else {
      new CampaignSuggestModal(
        this.app,
        this.campaigns,
        this.activeCampaign?.id ?? null,
        (campaign) => this.selectCampaign(campaign),
      ).open();
    }
  }

  /** Plan the import (a dry run), show the report, and write only when the user confirms. */
  async openStrongStartImport(): Promise<void> {
    const vault = new ObsidianWritableVault(this.app);
    const plan = await planStrongStartImport(vault);
    if (plan.notes.length === 0) {
      new Notice("No Strong Start notes found");
      return;
    }
    new StrongStartImportModal(this.app, plan, async () => {
      const result = await applyImportPlan(vault, plan);
      this.refresh();
      return result;
    }).open();
  }

  async selectCampaign(campaign: Campaign): Promise<void> {
    this.settings.activeCampaignId = campaign.id;
    await this.saveSettings();
    this.render();
  }
}
