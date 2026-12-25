import { Plugin } from "obsidian";

export interface BehindTheScreenSettings {
  activeCampaignId: string | null;
}

export const DEFAULT_SETTINGS: BehindTheScreenSettings = {
  activeCampaignId: null,
};

export default class BehindTheScreenPlugin extends Plugin {
  override settings: BehindTheScreenSettings = { ...DEFAULT_SETTINGS };

  override async onload(): Promise<void> {
    await this.loadSettings();
  }

  async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<BehindTheScreenSettings> | null;
    this.settings = { ...DEFAULT_SETTINGS, ...saved };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
