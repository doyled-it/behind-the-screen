import type { LinkCounts } from "./links";
import type { StripCounts } from "./strip";

/** Why a campaign was not exported at all. */
export type Refusal =
  "no-campaign" | "not-opted-in" | "missing-id" | "duplicate-id" | "unsafe-name";

/** Why a note of the campaign was left out of the bundle. */
export type ExcludeReason =
  | "private"
  | "session-zero"
  | "unknown-type"
  | "frontmatter-error"
  | "not-tied-to-campaign"
  | "failed-self-check"
  | "unclean-comment-markers";

export interface IncludedNote {
  path: string;
  title: string;
  slug: string;
  type: string;
  counts: StripCounts & LinkCounts;
  droppedKeys: string[];
}

export interface ExcludedNote {
  path: string;
  reason: ExcludeReason;
}

export interface ExportReport {
  campaignName: string;
  campaignId: string;
  refusal?: Refusal;
  included: IncludedNote[];
  excluded: ExcludedNote[];
}

const REFUSALS: Record<Refusal, string> = {
  "no-campaign": "No campaign note was found at that path. Nothing was exported.",
  "not-opted-in":
    "The campaign note does not set bts-publish: true, so nothing was exported. Add bts-publish: true to its frontmatter to publish this campaign.",
  "missing-id":
    "The campaign note needs a bts-id written as a lowercase kebab slug, such as lantern-coast. Nothing was exported.",
  "duplicate-id":
    "Another campaign note has the same bts-id. Give each campaign its own id. Nothing was exported.",
  "unsafe-name":
    "The campaign note's file name holds text that cannot be published. Rename the note. Nothing was exported.",
};

const REASONS: Record<ExcludeReason, string> = {
  private: "private (bts-visibility is not exactly players)",
  "session-zero": "session zero is never published",
  "unknown-type": "no known bts-type",
  "frontmatter-error": "frontmatter could not be read",
  "not-tied-to-campaign": "not tied to this campaign by bts-campaign or folder",
  "failed-self-check": "failed the final safety check",
  "unclean-comment-markers":
    "has %% markers that some readers would treat as literal (in code, math, an indented list, or unpaired); close, move or remove them",
};

function plural(n: number, one: string, many: string = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function removed(counts: IncludedNote["counts"]): string {
  const parts: string[] = [];
  if (counts.callouts) parts.push(plural(counts.callouts, "callout"));
  if (counts.comments + counts.htmlComments) {
    parts.push(plural(counts.comments + counts.htmlComments, "comment"));
  }
  if (counts.codeBlocks) parts.push(plural(counts.codeBlocks, "code block"));
  if (counts.dynamic) parts.push(plural(counts.dynamic, "dynamic snippet"));
  if (counts.dropped) parts.push(plural(counts.dropped, "link"));
  if (counts.embedsDropped) parts.push(plural(counts.embedsDropped, "embed"));
  return parts.length ? parts.join(", ") : "nothing";
}

/**
 * The text the DM reads before exporting. It names notes by path and title and counts what was
 * removed. It never repeats removed text.
 */
export function formatReport(report: ExportReport): string {
  const lines: string[] = [];
  const name = report.campaignName || "(unknown campaign)";
  lines.push(report.campaignId ? `Campaign: ${name} (${report.campaignId})` : `Campaign: ${name}`);
  if (report.refusal) {
    lines.push("", REFUSALS[report.refusal]);
    return lines.join("\n") + "\n";
  }
  lines.push("", `Will export ${plural(report.included.length, "note")}:`);
  for (const note of report.included) {
    const keys = note.droppedKeys.length ? `; dropped keys: ${note.droppedKeys.join(", ")}` : "";
    lines.push(`- ${note.title} (${note.type}): removed ${removed(note.counts)}${keys}`);
  }
  lines.push("", `Left out ${plural(report.excluded.length, "note")}:`);
  for (const note of report.excluded) lines.push(`- ${note.path}: ${REASONS[note.reason]}`);
  return lines.join("\n") + "\n";
}
