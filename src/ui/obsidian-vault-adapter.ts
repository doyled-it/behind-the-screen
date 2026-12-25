import { TFile, requestUrl, type App } from "obsidian";
import type { VaultAdapter } from "../core/vault-adapter";
import type { CreatableVault } from "../core/intake/apply";
import type { Http } from "../core/intake/client";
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
 * Adds writes, creation and removal, and reads the on-disk text so the writer's guard sees the
 * real current note.
 */
export class ObsidianWritableVault extends ObsidianVaultAdapter implements CreatableVault {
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

  /** Create a note, and any missing folders above it. Rejects when the path already exists. */
  async create(path: string, text: string): Promise<void> {
    await this.ensureFolder(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
    await this.obsidianApp.vault.create(path, text);
  }

  /** Delete a note. Used only to undo a note this plugin just created. */
  async remove(path: string): Promise<void> {
    await this.obsidianApp.vault.delete(this.file(path));
  }

  private async ensureFolder(dir: string): Promise<void> {
    let current = "";
    for (const part of dir.split("/").filter((p) => p !== "")) {
      current = current === "" ? part : `${current}/${part}`;
      if (this.obsidianApp.vault.getAbstractFileByPath(current)) continue;
      try {
        await this.obsidianApp.vault.createFolder(current);
      } catch (error) {
        // Another writer may have made it first; only a still-missing folder is a failure.
        if (!this.obsidianApp.vault.getAbstractFileByPath(current)) throw error;
      }
    }
  }
}

/** The `Http` the intake client uses, over Obsidian's `requestUrl` (no CORS, works on mobile). */
export function obsidianHttp(): Http {
  return {
    async post(url, headers, body) {
      const response = await requestUrl({ url, method: "POST", headers, body, throw: false });
      return { status: response.status, text: response.text };
    },
  };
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
