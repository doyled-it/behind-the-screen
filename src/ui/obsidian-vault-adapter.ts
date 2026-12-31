import { TFile, type App } from "obsidian";
import type { VaultAdapter } from "../core/vault-adapter";
import type { WritableVault } from "../core/import/strong-start/types";
import { indexFromSources, type NoteEntry } from "../core/note-index";

/** Reads Markdown notes through `app.vault`. Only notes are needed for campaigns. */
export class ObsidianVaultAdapter implements VaultAdapter {
  constructor(private readonly app: App) {}

  listFiles(): Promise<string[]> {
    return Promise.resolve(this.app.vault.getMarkdownFiles().map((file) => file.path));
  }

  read(path: string): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return Promise.reject(new Error(`No such file: ${path}`));
    return this.app.vault.cachedRead(file);
  }
}

/** Adds writes, and reads the on-disk text so the writer's guard sees the real current note. */
export class ObsidianWritableVault extends ObsidianVaultAdapter implements WritableVault {
  constructor(private readonly obsidianApp: App) {
    super(obsidianApp);
  }

  private file(path: string): TFile {
    const file = this.obsidianApp.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`No such file: ${path}`);
    return file;
  }

  override read(path: string): Promise<string> {
    try {
      return this.obsidianApp.vault.read(this.file(path));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async write(path: string, text: string): Promise<void> {
    await this.obsidianApp.vault.modify(this.file(path), text);
  }
}

/**
 * Index the vault from Obsidian's metadata cache, so no file is read again. The cache is empty
 * until it has resolved, so call this after `onLayoutReady` and on its events.
 */
export function indexFromMetadataCache(app: App): NoteEntry[] {
  return indexFromSources(
    app.vault.getMarkdownFiles().map((file) => ({
      path: file.path,
      frontmatter: app.metadataCache.getFileCache(file)?.frontmatter,
    })),
  );
}
