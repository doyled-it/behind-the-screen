import { TFile, type App } from "obsidian";
import type { VaultAdapter } from "../core/vault-adapter";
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
