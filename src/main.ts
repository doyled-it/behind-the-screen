import { Notice, Plugin, debounce } from "obsidian";
import { findCampaigns, getActiveCampaign, type Campaign } from "./core/campaigns";
import type { Journal } from "./core/edit/changes";
import { undoJournal } from "./core/edit/changes";
import { buildContext } from "./core/post-session/context";
import type { Draft } from "./core/post-session/draft";
import { noModelProvider, type DraftProvider } from "./core/post-session/draft-provider";
import { applyImportPlan, planStrongStartImport } from "./core/import/strong-start";
import type { PrepDraft } from "./core/pre-session/draft";
import {
  manualEncounterBuilder,
  type EncounterBuilder,
} from "./core/pre-session/encounter-builder";
import { CampaignSuggestModal } from "./ui/campaign-modal";
import {
  indexFromMetadataCache,
  ObsidianWritableVault as ImportVault,
} from "./ui/obsidian-vault-adapter";
import { ObsidianWritableVault } from "./ui/post-session/obsidian-writable-vault";
import { WalkthroughModal } from "./ui/post-session/walkthrough-modal";
import { StrongStartImportModal } from "./ui/strong-start-import-modal";
import { PrepModal } from "./ui/pre-session/prep-modal";
import { renderStatus } from "./ui/status-bar";

export interface BehindTheScreenSettings {
  activeCampaignId: string | null;
  /** The last applied post-session run, kept so it can be undone. */
  lastPostSession: Journal | null;
  /** An unfinished walkthrough, kept so a dismissed modal can resume. */
  postSessionDraft: { campaignId: string; draft: Draft; savedAt: string } | null;
  /** The last applied pre-session run, kept so it can be undone. */
  lastPreSession: Journal | null;
  /** An unfinished pre-session walkthrough, kept so a dismissed modal can resume. */
  preSessionDraft: { campaignId: string; draft: PrepDraft; savedAt: string } | null;
}

export const DEFAULT_SETTINGS: BehindTheScreenSettings = {
  activeCampaignId: null,
  lastPostSession: null,
  postSessionDraft: null,
  lastPreSession: null,
  preSessionDraft: null,
};

export default class BehindTheScreenPlugin extends Plugin {
  override settings: BehindTheScreenSettings = { ...DEFAULT_SETTINGS };
  campaigns: Campaign[] = [];
  private statusEl: HTMLElement | null = null;
  /** Who drafts text in the post-session walkthrough. The AI issue replaces this. */
  draftProvider: DraftProvider = noModelProvider;
  /** Who builds encounters in the pre-session walkthrough. The builder issue replaces this. */
  encounterBuilder: EncounterBuilder = manualEncounterBuilder;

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
    this.addCommand({
      id: "post-session",
      name: "Run post-session walkthrough",
      callback: () => void this.runPostSession(),
    });
    this.addCommand({
      id: "post-session-undo",
      name: "Undo last post-session walkthrough",
      callback: () => void this.undoLastPostSession(),
    });

    this.addCommand({
      id: "pre-session",
      name: "Run pre-session walkthrough",
      callback: () => void this.runPreSession(),
    });
    this.addCommand({
      id: "pre-session-undo",
      name: "Undo last pre-session walkthrough",
      callback: () => void this.undoLastPreSession(),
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
    const vault = new ImportVault(this.app);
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

  setDraftProvider(provider: DraftProvider): void {
    this.draftProvider = provider;
  }

  setEncounterBuilder(builder: EncounterBuilder): void {
    this.encounterBuilder = builder;
  }

  /** Open the pre-session walkthrough for the active campaign, or ask for one first. */
  async runPreSession(): Promise<void> {
    const campaign = this.activeCampaign;
    if (!campaign) {
      new Notice("Select a campaign first, then run the walkthrough again.");
      this.openSelector();
      return;
    }
    const ctx = buildContext(indexFromMetadataCache(this.app), campaign, this.campaigns);
    new PrepModal({
      app: this.app,
      ctx,
      vault: new ObsidianWritableVault(this.app),
      index: () => indexFromMetadataCache(this.app),
      provider: this.draftProvider,
      builder: this.encounterBuilder,
      savedDraft: this.settings.preSessionDraft,
      onDraft: (draft) => this.savePrepDraft(draft),
      onApplied: async (journal) => {
        this.settings.lastPreSession = journal;
        await this.saveSettings();
      },
    }).open();
  }

  /** Keep the unfinished prep draft for resuming, or clear it with null. */
  async savePrepDraft(draft: PrepDraft | null): Promise<void> {
    const campaign = this.activeCampaign;
    this.settings.preSessionDraft =
      draft && campaign
        ? { campaignId: campaign.id, draft, savedAt: new Date().toISOString() }
        : null;
    await this.saveSettings();
  }

  async undoLastPreSession(): Promise<void> {
    await this.undoLast("lastPreSession");
  }

  /** Open the walkthrough for the active campaign, or ask for one first. */
  async runPostSession(): Promise<void> {
    const campaign = this.activeCampaign;
    if (!campaign) {
      new Notice("Select a campaign first, then run the walkthrough again.");
      this.openSelector();
      return;
    }
    const ctx = buildContext(indexFromMetadataCache(this.app), campaign, this.campaigns);
    new WalkthroughModal({
      app: this.app,
      ctx,
      vault: new ObsidianWritableVault(this.app),
      provider: this.draftProvider,
      savedDraft: this.settings.postSessionDraft,
      onDraft: (draft) => this.saveDraft(draft),
      onApplied: async (journal) => {
        this.settings.lastPostSession = journal;
        await this.saveSettings();
      },
    }).open();
  }

  /** Keep the unfinished draft for resuming, or clear it with null. */
  async saveDraft(draft: Draft | null): Promise<void> {
    const campaign = this.activeCampaign;
    this.settings.postSessionDraft =
      draft && campaign
        ? { campaignId: campaign.id, draft, savedAt: new Date().toISOString() }
        : null;
    await this.saveSettings();
  }

  async undoLastPostSession(): Promise<void> {
    await this.undoLast("lastPostSession");
  }

  private async undoLast(key: "lastPostSession" | "lastPreSession"): Promise<void> {
    const journal = this.settings[key];
    if (!journal) {
      new Notice("Nothing to undo.");
      return;
    }
    const { skipped } = await undoJournal(new ObsidianWritableVault(this.app), journal);
    this.settings[key] =
      skipped.length === 0
        ? null
        : { ...journal, files: journal.files.filter((f) => skipped.includes(f.path)) };
    await this.saveSettings();
    new Notice(
      skipped.length === 0
        ? `Undid ${journal.label}.`
        : `Undid ${journal.label}, except for notes edited since: ${skipped.join(", ")}`,
    );
  }
}
