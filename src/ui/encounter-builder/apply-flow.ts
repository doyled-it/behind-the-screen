import { Notice } from "obsidian";
import { applyChangeSet, summarise, type ChangeSet } from "../../core/edit/changes";
import type { BuilderMode } from "./builder-types";

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");

export interface Review {
  set: ChangeSet;
  included: Set<string>;
}

/**
 * Write the ticked files once. `stale` means a file changed since the review, so nothing was
 * written and the caller rebuilds it. `failed` and `error` keep the review and the input.
 */
export async function applyReview(
  mode: Extract<BuilderMode, { kind: "write" }>,
  review: Review,
): Promise<"applied" | "stale" | "failed" | "error"> {
  try {
    const chosen: ChangeSet = {
      ...review.set,
      changes: review.set.changes.filter((c) => review.included.has(c.path)),
    };
    const result = await applyChangeSet(mode.vault, chosen);
    if (!result.ok && result.failed) {
      new Notice(
        `Could not write ${fileName(result.failed.path)}: ${result.failed.message.replace(/\.+$/, "")}. Nothing was changed.`,
      );
      return "failed";
    }
    if (!result.ok) {
      new Notice(
        `${result.stale.map(fileName).join(", ")} changed while you were working. The review has been rebuilt.`,
      );
      return "stale";
    }
    const { created, modified } = summarise(chosen);
    new Notice(
      `Updated ${modified} ${modified === 1 ? "note" : "notes"}, created ${created}. Undo with the command Undo last encounter build.`,
    );
    await mode.onApplied(result.journal);
    await mode.onDraft(null);
    return "applied";
  } catch (error) {
    new Notice(
      `Could not write the changes: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    return "error";
  }
}
