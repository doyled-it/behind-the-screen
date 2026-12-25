import type { VaultAdapter } from "../../src/core/vault-adapter";

/** A vault held in a map of path to text. Paths use forward slashes, relative to the root. */
export class InMemoryVault implements VaultAdapter {
  private readonly files: Map<string, string>;

  constructor(files: Record<string, string>) {
    this.files = new Map(Object.entries(files));
  }

  listFiles(): Promise<string[]> {
    return Promise.resolve([...this.files.keys()]);
  }

  read(path: string): Promise<string> {
    const text = this.files.get(path);
    if (text === undefined) {
      return Promise.reject(new Error(`No such file: ${path}`));
    }
    return Promise.resolve(text);
  }
}
