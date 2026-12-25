import { Notice, Plugin, debounce } from "obsidian";
import { findCampaigns, getActiveCampaign, type Campaign } from "./core/campaigns";
import { applyImportPlan, planStrongStartImport } from "./core/import/strong-start";
import { applyIntakePlan } from "./core/intake/apply";
import { ackRecords, pullRecords, type Http } from "./core/intake/client";
import { parseConnection } from "./core/intake/connection";
import { planIntakeImport } from "./core/intake/plan";
import { IntakeConnectionModal } from "./ui/intake-connection-modal";
import { clearConnection, loadConnection, saveConnection } from "./ui/intake-connection";
import { IntakePullModal } from "./ui/intake-pull-modal";
import { CampaignSuggestModal } from "./ui/campaign-modal";
import {
  indexFromMetadataCache,
  ObsidianWritableVault,
  obsidianHttp,
} from "./ui/obsidian-vault-adapter";
import { StrongStartImportModal } from "./ui/strong-start-import-modal";
import { renderStatus } from "./ui/status-bar";

export interface BehindTheScreenSettings {
  activeCampaignId: string | null;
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
    const vault = new ObsidianWritableVault(this.app);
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
}
