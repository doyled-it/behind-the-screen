import type { Secret } from "../edit/callout";
import type { NoteEntry } from "../note-index";
import type { VaultAdapter } from "../vault-adapter";
import type { CampaignContext, NoteRef, SessionRef } from "../post-session/context";

export interface PrepThread extends NoteRef {
  /** `open`, `dormant` or the raw value; never `resolved` (those are left out). */
  status: string;
  /** The previous session's `bts-threads` listed it. */
  touchedLast: boolean;
}

export interface PrepEncounter extends NoteRef {
  /** Path of the session the note's `bts-session` links to, or null when unset or unresolved. */
  sessionPath: string | null;
}

/** What the prep walkthrough reads. Built by `loadPrepContext`. */
export interface PrepContext {
  base: CampaignContext;
  /** The session being prepped, or null when it will be created. */
  session: SessionRef | null;
  /** The text of the session note, or null when there is none. */
  sessionText: string | null;
  /** The last played session below the target (else the highest below it). */
  previous: SessionRef | null;
  /** The open `## Recap` text of `previous`, or "" when empty or a placeholder. */
  recap: string;
  /** Existing text under `## Strong start` in the target's callout, "" when empty or placeholder. */
  strongStart: string;
  /** Non-placeholder bullets already under `## Scenes`, without the bullet marker. */
  seeds: string[];
  /** Unrevealed secrets already in the target (carried forward or written by hand). */
  carried: Pick<Secret, "id" | "text">[];
  /** Threads whose status is not resolved, those touched last session first, then by name. */
  threads: PrepThread[];
  /** `previous`'s `bts-npcs`, resolved to NPC notes. */
  lastNpcs: NoteRef[];
  /** Creature notes: `statblock` true, "true" or "inline", or `bts-type: creature`. Whole vault. */
  creatures: NoteRef[];
  encounters: PrepEncounter[];
  /** The folder that holds encounter notes for the campaign, or `<campaign folder>/encounters`. */
  encounterFolder: string;
}

/** Read the target session and its neighbours. `sessionPath` null means "will be created". */
export declare function loadPrepContext(
  vault: VaultAdapter,
  index: readonly NoteEntry[],
  base: CampaignContext,
  sessionPath: string | null,
): Promise<PrepContext>;
