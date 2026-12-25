/**
 * The only way core code reads a vault. Paths are relative to the vault root and use forward
 * slashes. The Obsidian-backed implementation lives outside core; tests use in-memory and
 * on-disk implementations.
 */
export interface VaultAdapter {
  /** Every file path in the vault, relative to its root, using forward slashes. */
  listFiles(): Promise<string[]>;
  /** The UTF-8 text of one file. Rejects when the file does not exist. */
  read(path: string): Promise<string>;
}
