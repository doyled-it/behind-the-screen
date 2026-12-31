import type { FileChange } from "./changes";
import type { VaultAdapter } from "../vault-adapter";

interface Slot {
  kind: "create" | "modify";
  before?: string;
  text: string;
}

/** The notes the plan touches, keyed by path, so a file appears once however many steps edit it. */
export class Sheet {
  private readonly slots = new Map<string, Slot>();
  readonly notes: string[] = [];

  constructor(private readonly vault: VaultAdapter) {}

  async get(path: string): Promise<string | null> {
    const known = this.slots.get(path);
    if (known) return known.text;
    try {
      const text = await this.vault.read(path);
      this.slots.set(path, { kind: "modify", before: text, text });
      return text;
    } catch {
      this.notes.push(`Could not read ${path}, so it was left out.`);
      return null;
    }
  }

  async edit(path: string, fn: (text: string) => string): Promise<void> {
    const text = await this.get(path);
    const slot = this.slots.get(path);
    if (text === null || !slot) return;
    slot.text = fn(text);
  }

  create(path: string, text: string): void {
    this.slots.set(path, { kind: "create", text });
  }

  changes(): FileChange[] {
    const out: FileChange[] = [];
    for (const [path, slot] of this.slots) {
      if (slot.kind === "create") out.push({ path, kind: "create", after: slot.text });
      else if (slot.text !== slot.before) {
        out.push({ path, kind: "modify", before: slot.before, after: slot.text });
      }
    }
    return out;
  }
}

export function hasKey(text: string, key: string): boolean {
  const block = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  return new RegExp(`^${key}\\s*:`, "m").test(block);
}

/** Add a line at the end of a note, unless it is already there. Line endings are kept. */
export function appendLine(text: string, line: string): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  if (text.split(/\r?\n/).some((l) => l.trim() === line)) return text;
  const sep = text === "" || /\r?\n$/.test(text) ? "" : eol;
  return `${text}${sep}${eol}${line}${eol}`;
}

export function defined(values: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).filter(([, v]) => v !== undefined && v !== ""),
  ) as Record<string, string>;
}
