import type { WritableVault } from "../import/strong-start/types";
import type { IntakePlan } from "./plan";

/** A vault that can also create and remove notes. The UI layer and test helpers provide it. */
export interface CreatableVault extends WritableVault {
  /** Create a new note. Rejects when the path exists or the write fails. */
  create(path: string, text: string): Promise<void>;
  /** Delete a note. Rejects when the delete fails. */
  remove(path: string): Promise<void>;
}

export interface IntakeApplyResult {
  /** Paths written and kept. */
  written: string[];
  /** Record ids safe to acknowledge: written, or already identical. Empty when the run failed. */
  ackIds: string[];
  /** Paths left alone because a note appeared or changed after the plan was built. */
  conflicts: string[];
  /** Paths of conflicts the user did not choose to replace. */
  skipped: string[];
  /** Set when a write failed. Every earlier write was undone. */
  failed?: { path: string; message: string };
  /** Paths undone after a failure. */
  rolledBack: string[];
}

async function readOrNull(vault: CreatableVault, path: string): Promise<string | null> {
  try {
    return await vault.read(path);
  } catch {
    return null;
  }
}

/**
 * Write an intake plan. `create` entries are created only while the path is still absent. A
 * `conflict` is replaced only when its path is in `choices.replace` and the note still equals the
 * text the plan saw. `unchanged` entries need no write. Only written or identical records are
 * acknowledged. If a write fails, created notes are removed and replaced ones restored, and
 * nothing is acknowledged.
 */
export async function applyIntakePlan(
  vault: CreatableVault,
  plan: IntakePlan,
  choices: { replace: ReadonlySet<string> },
): Promise<IntakeApplyResult> {
  const result: IntakeApplyResult = {
    written: [],
    ackIds: [],
    conflicts: [],
    skipped: [],
    rolledBack: [],
  };
  /** path -> original text, or null for a note this run created. */
  const undo = new Map<string, string | null>();
  const pending: string[] = [];

  const fail = async (path: string, error: unknown): Promise<IntakeApplyResult> => {
    result.failed = { path, message: error instanceof Error ? error.message : String(error) };
    for (const [p, original] of [...undo].reverse()) {
      try {
        if (original === null) await vault.remove(p);
        else await vault.write(p, original);
        result.rolledBack.push(p);
      } catch {
        // Best effort: a path that could not be restored stays in `written`.
      }
    }
    result.written = result.written.filter((p) => !result.rolledBack.includes(p));
    result.ackIds = [];
    return result;
  };

  for (const e of plan.entries) {
    if (e.action === "rejected") continue;
    if (e.action === "unchanged") {
      pending.push(e.id);
      continue;
    }
    if (e.action === "create") {
      if ((await readOrNull(vault, e.path)) !== null) {
        result.conflicts.push(e.path);
        continue;
      }
      try {
        await vault.create(e.path, e.after);
      } catch (error) {
        return fail(e.path, error);
      }
      undo.set(e.path, null);
    } else {
      if (!choices.replace.has(e.path)) {
        result.skipped.push(e.path);
        continue;
      }
      const current = await readOrNull(vault, e.path);
      if (current === null || current !== e.before) {
        result.conflicts.push(e.path);
        continue;
      }
      try {
        await vault.write(e.path, e.after);
      } catch (error) {
        return fail(e.path, error);
      }
      undo.set(e.path, e.before);
    }
    result.written.push(e.path);
    pending.push(e.id);
  }
  result.ackIds = pending;
  return result;
}
