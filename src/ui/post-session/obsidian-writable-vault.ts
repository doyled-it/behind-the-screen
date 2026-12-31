import { TFile, requireApiVersion, type App } from "obsidian";
import type { WritableVault } from "../../core/edit/writable-vault";
import { ObsidianVaultAdapter } from "../obsidian-vault-adapter";

/** Reads and writes notes through `app.vault`. Writes are checked against the text the plan saw. */
export class ObsidianWritableVault extends ObsidianVaultAdapter implements WritableVault {
  constructor(private readonly vaultApp: App) {
    super(vaultApp);
  }

  /** Read through `vault.read`, not the cache, so a just-written note is never stale. */
  override read(path: string): Promise<string> {
    return this.file(path).then((file) => this.vaultApp.vault.read(file));
  }

  async create(path: string, text: string): Promise<void> {
    await this.ensureFolder(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
    await this.vaultApp.vault.create(path, text);
  }

  async modify(path: string, expectedBefore: string, after: string): Promise<void> {
    const file = await this.file(path);
    const check = (current: string) => {
      if (current !== expectedBefore) throw new Error(`Changed since read: ${path}`);
      return after;
    };
    if (requireApiVersion("1.1.0")) {
      await this.vaultApp.vault.process(file, check);
    } else {
      // Older Obsidian has no atomic process. Check, then write.
      const current = await this.vaultApp.vault.read(file);
      await this.vaultApp.vault.modify(file, check(current));
    }
  }

  async remove(path: string): Promise<void> {
    const file = await this.file(path);
    if (requireApiVersion("1.6.6")) await this.vaultApp.fileManager.trashFile(file);
    else await this.vaultApp.vault.trash(file, true);
  }

  private file(path: string): Promise<TFile> {
    const file = this.vaultApp.vault.getAbstractFileByPath(path);
    return file instanceof TFile
      ? Promise.resolve(file)
      : Promise.reject(new Error(`No such file: ${path}`));
  }

  private async ensureFolder(dir: string): Promise<void> {
    let built = "";
    for (const part of dir.split("/").filter(Boolean)) {
      built = built === "" ? part : `${built}/${part}`;
      if (!this.vaultApp.vault.getAbstractFileByPath(built)) {
        await this.vaultApp.vault.createFolder(built);
      }
    }
  }
}
