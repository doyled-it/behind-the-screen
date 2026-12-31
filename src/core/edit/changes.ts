import type { WritableVault } from "./writable-vault";

export interface FileChange {
  path: string;
  kind: "create" | "modify";
  before?: string;
  after: string;
}

export interface ChangeSet {
  label: string;
  changes: FileChange[];
  /** Plain-language warnings for the review screen. */
  notes: string[];
}

export interface DiffLine {
  op: "same" | "add" | "del";
  text: string;
}

export interface JournalFile {
  path: string;
  kind: "create" | "modify";
  before?: string;
  after: string;
}

export interface Journal {
  at: string;
  label: string;
  files: JournalFile[];
}

function toLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** A line diff by longest common subsequence. Fine for note-sized text. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = toLines(before);
  const b = toLines(after);
  const w = b.length + 1;
  const table = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * w + j] =
        a[i] === b[j]
          ? (table[(i + 1) * w + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * w + j] ?? 0, table[i * w + j + 1] ?? 0);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ op: "same", text: a[i] ?? "" });
      i++;
      j++;
    } else if ((table[(i + 1) * w + j] ?? 0) >= (table[i * w + j + 1] ?? 0)) {
      out.push({ op: "del", text: a[i++] ?? "" });
    } else {
      out.push({ op: "add", text: b[j++] ?? "" });
    }
  }
  while (i < a.length) out.push({ op: "del", text: a[i++] ?? "" });
  while (j < b.length) out.push({ op: "add", text: b[j++] ?? "" });
  return out;
}

export function summarise(set: ChangeSet): { created: number; modified: number } {
  let created = 0;
  let modified = 0;
  for (const c of set.changes) {
    if (c.kind === "create") created++;
    else modified++;
  }
  return { created, modified };
}

async function readOrNull(vault: WritableVault, path: string): Promise<string | null> {
  try {
    return await vault.read(path);
  } catch {
    return null;
  }
}

/** Paths whose current text is not `before`, or that already exist when `kind` is `create`. */
export async function findStale(vault: WritableVault, set: ChangeSet): Promise<string[]> {
  const stale: string[] = [];
  for (const change of set.changes) {
    const current = await readOrNull(vault, change.path);
    const ok = change.kind === "create" ? current === null : current === (change.before ?? "");
    if (!ok) stale.push(change.path);
  }
  return stale;
}

/**
 * Undo the writes of a failed apply, newest first. A file that was edited since is left alone.
 * Keeps going past a file it cannot restore, then throws one error naming every such file.
 */
async function rollBack(
  vault: WritableVault,
  written: JournalFile[],
  cause: unknown,
): Promise<void> {
  const stuck: string[] = [];
  for (const file of [...written].reverse()) {
    try {
      if (file.kind === "create") {
        if ((await readOrNull(vault, file.path)) !== file.after) {
          stuck.push(file.path);
          continue;
        }
        await vault.remove(file.path);
      } else {
        await vault.modify(file.path, file.after, file.before ?? "");
      }
    } catch {
      stuck.push(file.path);
    }
  }
  if (stuck.length > 0) {
    const names = stuck.join(", ");
    const noun = stuck.length === 1 ? "that note" : "those notes";
    throw Object.assign(
      new Error(`Could not restore ${names} after a failed write. Check ${noun}.`),
      { cause },
    );
  }
}

export type ApplyResult =
  | { ok: true; journal: Journal }
  | { ok: false; stale: string[]; failed?: { path: string; message: string } };

/**
 * Apply every change, or none. A stale path is reported in `stale`; a write that throws is
 * reported in `failed` (with `stale` empty) after the earlier writes are rolled back.
 */
export async function applyChangeSet(
  vault: WritableVault,
  set: ChangeSet,
  now: () => Date = () => new Date(),
): Promise<ApplyResult> {
  const stale = await findStale(vault, set);
  if (stale.length > 0) return { ok: false, stale };
  const files: JournalFile[] = [];
  for (const change of set.changes) {
    try {
      if (change.kind === "create") {
        await vault.create(change.path, change.after);
        files.push({ path: change.path, kind: "create", after: change.after });
      } else {
        const before = change.before ?? "";
        await vault.modify(change.path, before, change.after);
        files.push({ path: change.path, kind: "modify", before, after: change.after });
      }
    } catch (error) {
      await rollBack(vault, files, error);
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, stale: [], failed: { path: change.path, message } };
    }
  }
  return { ok: true, journal: { at: now().toISOString(), label: set.label, files } };
}

/**
 * Undo a journal: restore `before` or remove created files, only where the current text still
 * equals what was written. Anything else is left alone and listed as skipped.
 */
export async function undoJournal(
  vault: WritableVault,
  journal: Journal,
): Promise<{ restored: string[]; skipped: string[] }> {
  const restored: string[] = [];
  const skipped: string[] = [];
  for (const file of journal.files) {
    const current = await readOrNull(vault, file.path);
    if (current !== file.after) {
      skipped.push(file.path);
      continue;
    }
    if (file.kind === "create") await vault.remove(file.path);
    else await vault.modify(file.path, file.after, file.before ?? "");
    restored.push(file.path);
  }
  return { restored, skipped };
}
