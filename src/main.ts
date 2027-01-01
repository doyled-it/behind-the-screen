import { Notice, Plugin, debounce } from "obsidian";
import { findCampaigns, getActiveCampaign, type Campaign } from "./core/campaigns";
import type { Journal } from "./core/edit/changes";
import { undoJournal } from "./core/edit/changes";
import { noEncounterAdvisor, type EncounterAdvisor } from "./core/encounter-builder/advisor";
import type { BuilderState } from "./core/encounter-builder/state";
import { trackerSyncWarning } from "./core/encounter-builder/tracker-sync";
import { INITIATIVE_TRACKER_SETTINGS_PATH } from "./core/validator";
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
import { EncounterBuilderModal, type SavedBuild } from "./ui/encounter-builder/builder-modal";
import { createEncounterBuilder } from "./ui/encounter-builder/encounter-builder";
import {
  indexFromMetadataCache,
  ObsidianWritableVault as ImportVault,
  obsidianHttp,
} from "./ui/obsidian-vault-adapter";
import { ObsidianWritableVault } from "./ui/post-session/obsidian-writable-vault";
import { WalkthroughModal } from "./ui/post-session/walkthrough-modal";
import { applyIntakePlan } from "./core/intake/apply";
import { ackRecords, pullRecords, type Http } from "./core/intake/client";
import { parseConnection } from "./core/intake/connection";
import { planIntakeImport } from "./core/intake/plan";
import { IntakeConnectionModal } from "./ui/intake-connection-modal";
import { clearConnection, loadConnection, saveConnection } from "./ui/intake-connection";
import { IntakePullModal } from "./ui/intake-pull-modal";
import { StrongStartImportModal } from "./ui/strong-start-import-modal";
import { PrepModal } from "./ui/pre-session/prep-modal";
import { runPublishExport } from "./ui/publish-command";
import { registerAi } from "./ui/ai/register";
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
  /** The last applied encounter build, kept so it can be undone. */
  lastEncounterBuild: Journal | null;
  /** An unfinished encounter build, kept so a dismissed builder can resume. */
  /** Unfinished encounter builds, one per campaign id. */
  encounterDrafts: Partial<Record<string, SavedBuild>>;
  /** The intake site origin from the connection string. Not secret. */
  intakeSite: string;
  /** The campaign id the connection is for. Not secret. */
  intakeCampaign: string;
  /** The site's public signing key, pinned at setup. Not secret. */
  intakeKey: JsonWebKey | null;
  /** The token, only when the app has no SecretStorage. Empty otherwise. */
  intakeToken: string;
}

export const DEFAULT_SETTINGS: BehindTheScreenSettings = {
  activeCampaignId: null,
  lastPostSession: null,
  postSessionDraft: null,
  lastPreSession: null,
  preSessionDraft: null,
  lastEncounterBuild: null,
  encounterDrafts: {},
  intakeSite: "",
  intakeCampaign: "",
  intakeKey: null,
  intakeToken: "",
};

export default class BehindTheScreenPlugin extends Plugin {
  override settings: BehindTheScreenSettings = { ...DEFAULT_SETTINGS };
  campaigns: Campaign[] = [];
  /** The network call the intake client uses. Tests replace it. */
  intakeHttp: Http = obsidianHttp();
  private statusEl: HTMLElement | null = null;
  /** Who drafts text in the walkthroughs. Optional AI replaces this when the DM turns it on. */
  draftProvider: DraftProvider = noModelProvider;
  /** Who builds encounters in the pre-session walkthrough. Set to the built-in builder on load. */
  encounterBuilder: EncounterBuilder = manualEncounterBuilder;
  /** Who suggests encounter ideas. The AI issue replaces this. */
  encounterAdvisor: EncounterAdvisor = noEncounterAdvisor;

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

    this.encounterBuilder = createEncounterBuilder({
      app: this.app,
      index: () => indexFromMetadataCache(this.app),
      campaigns: () => this.campaigns,
      activeCampaign: () => this.activeCampaign,
      trackerWarning: () => this.trackerWarning(),
      advisor: () => this.encounterAdvisor,
    });
    this.addCommand({
      id: "build-encounter",
      name: "Build an encounter",
      callback: () => void this.runBuildEncounter(),
    });
    this.addCommand({
      id: "encounter-builder-undo",
      name: "Undo last encounter build",
      callback: () => void this.undoLastEncounterBuild(),
    });
    this.addCommand({
      id: "export-publish-bundle",
      name: "Export active campaign for the site",
      callback: () => void this.exportPublishBundle(),
    });

    this.addCommand({
      id: "set-up-intake",
      name: "Set up intake connection",
      callback: () => this.setUpIntake(),
    });

    this.addCommand({
      id: "pull-intake",
      name: "Pull new characters from the intake site",
      callback: () => void this.pullIntake(),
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

    registerAi(this);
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

  exportPublishBundle(): Promise<void> {
    return runPublishExport(this.app, this.activeCampaign);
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

  /** Open the paste field for the connection string. */
  setUpIntake(): void {
    new IntakeConnectionModal(
      this.app,
      loadConnection(this.app, this.settings) !== null,
      async (text) => {
        const parsed = parseConnection(text);
        if (!parsed.ok) return { ok: false, error: parsed.error };
        const where = saveConnection(this.app, this.settings, parsed.value);
        await this.saveSettings();
        new Notice(
          where === "secret"
            ? "Intake connection saved. The token is in Obsidian's secret storage."
            : "Intake connection saved. The token is in plain text in the plugin's data.json; keep that file out of sync and public repositories.",
        );
        return { ok: true };
      },
      async () => {
        clearConnection(this.app, this.settings);
        await this.saveSettings();
        new Notice("Intake connection removed");
      },
    ).open();
  }

  /** Pull records, show the dry run, and write and acknowledge only when the user confirms. */
  async pullIntake(): Promise<void> {
    const conn = loadConnection(this.app, this.settings);
    if (!conn) {
      new Notice('Set up the intake connection first (command "Set up intake connection")');
      return;
    }
    const active = this.activeCampaign;
    if (!active) {
      new Notice("Choose an active campaign first");
      return;
    }
    if (active.id !== conn.campaign) {
      new Notice(
        `The active campaign (${active.id}) does not match the intake connection (${conn.campaign})`,
      );
      return;
    }
    const pulled = await pullRecords(this.intakeHttp, conn);
    if (!pulled.ok) {
      new Notice(pulled.error);
      return;
    }
    if (pulled.records.length === 0) {
      new Notice("No new characters on the intake site");
      return;
    }
    const vault = new ImportVault(this.app);
    const plan = await planIntakeImport(pulled.records, conn, vault, active);
    new IntakePullModal(this.app, plan, async (replace) => {
      const apply = await applyIntakePlan(vault, plan, { replace });
      const ack =
        apply.ackIds.length > 0 ? await ackRecords(this.intakeHttp, conn, apply.ackIds) : null;
      this.refresh();
      return { apply, ack };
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

  setEncounterAdvisor(advisor: EncounterAdvisor): void {
    this.encounterAdvisor = advisor;
  }

  /**
   * A warning about Initiative Tracker's sync setting, or undefined when all is well. Reads the
   * plugin's settings file through the adapter and never writes it.
   */
  async trackerWarning(): Promise<string | undefined> {
    const { adapter, configDir } = this.app.vault;
    const base = `${configDir}/plugins/initiative-tracker`;
    try {
      const installed = await adapter.exists(base);
      const file = `${configDir}/${INITIATIVE_TRACKER_SETTINGS_PATH}`;
      const text = (await adapter.exists(file)) ? await adapter.read(file) : null;
      return trackerSyncWarning(installed, text);
    } catch {
      return undefined;
    }
  }

  /** Open the encounter builder for the active campaign, or ask for one first. */
  async runBuildEncounter(): Promise<void> {
    const campaign = this.activeCampaign;
    if (!campaign) {
      new Notice("Select a campaign first, then build the encounter again.");
      this.openSelector();
      return;
    }
    const index = indexFromMetadataCache(this.app);
    const trackerWarning = await this.trackerWarning();
    new EncounterBuilderModal({
      app: this.app,
      ctx: buildContext(index, campaign, this.campaigns),
      index,
      campaigns: this.campaigns,
      advisor: this.encounterAdvisor,
      ...(trackerWarning !== undefined && { trackerWarning }),
      mode: {
        kind: "write",
        vault: new ObsidianWritableVault(this.app),
        savedDraft: this.settings.encounterDrafts[campaign.id] ?? null,
        onDraft: (state) => this.saveEncounterDraft(campaign.id, state),
        onApplied: async (journal) => {
          this.settings.lastEncounterBuild = journal;
          await this.saveSettings();
        },
      },
    }).open();
  }

  /** Keep a campaign's unfinished build for resuming, or clear it with null. */
  async saveEncounterDraft(campaignId: string, state: BuilderState | null): Promise<void> {
    const drafts = { ...this.settings.encounterDrafts };
    if (state) drafts[campaignId] = { campaignId, state, savedAt: new Date().toISOString() };
    else delete drafts[campaignId];
    this.settings.encounterDrafts = drafts;
    await this.saveSettings();
  }

  async undoLastEncounterBuild(): Promise<void> {
    await this.undoLast("lastEncounterBuild");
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

  private async undoLast(
    key: "lastPostSession" | "lastPreSession" | "lastEncounterBuild",
  ): Promise<void> {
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
