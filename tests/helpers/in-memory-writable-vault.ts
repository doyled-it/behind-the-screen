import type { WritableVault } from "../../src/core/edit/writable-vault";

/** An in-memory vault with the three write methods of `WritableVault`. */
export class InMemoryWritableVault implements WritableVault {
  private readonly files: Map<string, string>;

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

  create(path: string, text: string): Promise<void> {
    if (this.files.has(path)) return Promise.reject(new Error(`File exists: ${path}`));
    this.files.set(path, text);
    return Promise.resolve();
  }

  modify(path: string, expectedBefore: string, after: string): Promise<void> {
    const current = this.files.get(path);
    if (current === undefined) return Promise.reject(new Error(`No such file: ${path}`));
    if (current !== expectedBefore) return Promise.reject(new Error(`Changed since read: ${path}`));
    this.files.set(path, after);
    return Promise.resolve();
  }

  remove(path: string): Promise<void> {
    if (!this.files.delete(path)) return Promise.reject(new Error(`No such file: ${path}`));
    return Promise.resolve();
  }

  snapshot(): Record<string, string> {
    return Object.fromEntries(this.files);
  }
}
