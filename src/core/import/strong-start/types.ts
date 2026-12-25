import type { VaultAdapter } from "../../vault-adapter";

/** A vault the importer can write to. Core code gets it from the UI layer or a test helper. */
export interface WritableVault extends VaultAdapter {
  /** Replace the whole text of an existing note. Rejects when the write fails. */
  write(path: string, text: string): Promise<void>;
}

/**
 * Stable codes, also used as the `reason` of a skipped note:
 * - already-standard: the note has `bts-type`, so it is left alone
 * - unknown-type: `lazyCampaign.type` is missing or not one of the nine Strong Start types
 * - no-campaign: no campaign resolves for a note that needs one
 * - no-session-number: a session with no usable number
 * - would-not-validate: the mapped note would fail `validateNote`
 * - byte-order-mark: the note starts with a byte order mark, which the patcher does not handle
 * - unsafe-edit: the edit would change an existing key, or the result does not parse
 * Warning-only codes (the note is still imported):
 * - bad-field: a Strong Start field is missing or malformed and was not mapped
 * - key-exists: the note already has this key; the existing value is kept
 * - campaign-fallback: the campaign link did not resolve; folder or only-campaign was used
 * - id-adjusted: a campaign id was missing or duplicate and was generated
 */
export interface ImportWarning {
  path: string;
  code: string;
  message: string;
}

export interface PlannedNote {
  path: string;
  /** `lazyCampaign.type`, or "" when it is missing. */
  ssType: string;
  action: "import" | "skip";
  /** Set when `action` is "skip": one of the codes above. */
  reason?: string;
  /** The frontmatter lines this import adds, in order. Empty for a skip. */
  added: [key: string, value: unknown][];
  /** The text appended after the existing body. "" when none. */
  bodyAdded: string;
  warnings: ImportWarning[];
  /** The note text the plan was built from. */
  before: string;
  /** The note text after the import. Equal to `before` for a skip. */
  after: string;
}

export interface ImportPlan {
  /** Every note with a `lazyCampaign` mapping, sorted by path. */
  notes: PlannedNote[];
  /** Markdown notes that have no `lazyCampaign` key and are not part of the import. */
  ignored: number;
}

export interface ApplyResult {
  /** Paths written. */
  written: string[];
  /** Paths skipped because the note changed after the plan was built. */
  conflicts: string[];
  /** Set when a write failed. Every earlier write was restored. */
  failed?: { path: string; message: string };
  /** Paths restored to their original text after a failure. */
  rolledBack: string[];
}

/** The nine Strong Start note types, in report order. */
export const STRONG_START_TYPES = [
  "campaign",
  "session",
  "session-zero",
  "pc",
  "npc",
  "location",
  "quest",
  "monster",
  "table",
] as const;
