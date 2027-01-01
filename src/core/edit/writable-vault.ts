import type { VaultAdapter } from "../vault-adapter";

/**
 * A vault that can also be written. `create` rejects when the path exists. `modify` rejects when
 * the current text differs from `expectedBefore`. The Obsidian-backed implementation lives outside
 * core; tests use an in-memory one.
 */
export interface WritableVault extends VaultAdapter {
  create(path: string, text: string): Promise<void>;
  modify(path: string, expectedBefore: string, after: string): Promise<void>;
  remove(path: string): Promise<void>;
}
