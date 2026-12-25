import { promises as fs } from "node:fs";
import path from "node:path";
import type { VaultAdapter } from "../../src/core/vault-adapter";

export interface NodeFsVaultOptions {
  /** Include dot-directories and dotfiles. Default false: `.obsidian` is skipped. */
  includeDotfiles?: boolean;
}

/** A vault read from a directory on disk. Paths are relative to that directory, with `/`. */
export class NodeFsVault implements VaultAdapter {
  constructor(
    private readonly root: string,
    private readonly options: NodeFsVaultOptions = {},
  ) {}

  async listFiles(): Promise<string[]> {
    const out: string[] = [];
    await this.walk("", out);
    return out.sort();
  }

  read(file: string): Promise<string> {
    return fs.readFile(path.join(this.root, file), "utf8");
  }

  private async walk(rel: string, out: string[]): Promise<void> {
    const entries = await fs.readdir(path.join(this.root, rel), { withFileTypes: true });
    for (const entry of entries) {
      if (!this.options.includeDotfiles && entry.name.startsWith(".")) continue;
      const next = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        await this.walk(next, out);
      } else if (entry.isFile()) {
        out.push(next);
      }
    }
  }
}
