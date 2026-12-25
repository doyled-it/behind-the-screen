import type { ApplyResult, ImportPlan, WritableVault } from "./types";

/**
 * Write an import plan to a vault. Each write is guarded: the note's current text must equal the
 * text the plan was built from, or it is reported as a conflict and left alone (so is a note that can no longer be read). When a write
 * fails, every note written earlier in this run is restored to its original text.
 *
 * TODO: this module should move to the shared edit layer once that is on main.
 */
export async function applyImportPlan(
  vault: WritableVault,
  plan: ImportPlan,
): Promise<ApplyResult> {
  const result: ApplyResult = { written: [], conflicts: [], rolledBack: [] };
  const originals = new Map<string, string>();

  for (const note of plan.notes) {
    if (note.action !== "import") continue;
    let current: string;
    try {
      current = await vault.read(note.path);
    } catch {
      // The note was deleted or became unreadable after the plan: leave it, apply the rest.
      result.conflicts.push(note.path);
      continue;
    }
    if (current !== note.before) {
      result.conflicts.push(note.path);
      continue;
    }
    try {
      await vault.write(note.path, note.after);
    } catch (error) {
      result.failed = {
        path: note.path,
        message: error instanceof Error ? error.message : String(error),
      };
      for (const path of result.written) {
        try {
          await vault.write(path, originals.get(path) ?? "");
          result.rolledBack.push(path);
        } catch {
          // Best effort: a failed restore is left out of rolledBack.
        }
      }
      return result;
    }
    originals.set(note.path, note.before);
    result.written.push(note.path);
  }
  return result;
}
