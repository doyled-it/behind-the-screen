import type { WritableVault } from "../../src/core/import/strong-start/types";

/** An in-memory `WritableVault` that counts writes and can be told to fail on a path. */
export class WritableMemoryVault implements WritableVault {
  readonly files: Map<string, string>;
  writes: string[] = [];
  failWrite = new Set<string>();

  constructor(files: Record<string, string>) {
    this.files = new Map(Object.entries(files));
  }

  listFiles(): Promise<string[]> {
    return Promise.resolve([...this.files.keys()]);
  }

  read(path: string): Promise<string> {
    const text = this.files.get(path);
    if (text === undefined) return Promise.reject(new Error(`No such file: ${path}`));
    return Promise.resolve(text);
  }

  write(path: string, text: string): Promise<void> {
    if (this.failWrite.has(path)) return Promise.reject(new Error(`write failed: ${path}`));
    this.files.set(path, text);
    this.writes.push(path);
    return Promise.resolve();
  }
}
