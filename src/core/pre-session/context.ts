import { findCampaigns, resolveCampaign } from "../campaigns";
import { listSecrets, readOpenSection, readSection, type Secret } from "../edit/callout";
import { linkName } from "../edit/links";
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

const isPlaceholder = (text: string) => text === "Not yet played." || /^<.*>$/.test(text);

const dirname = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const noteName = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
const stripMd = (path: string) => path.replace(/\.md$/i, "");

function toRef(note: NoteEntry): NoteRef {
  return { path: note.path, name: noteName(note.path), fm: note.frontmatter };
}

const byName = (a: NoteRef, b: NoteRef) =>
  a.name.localeCompare(b.name) || a.path.localeCompare(b.path);

/** The note a link value points at: by path when it has a folder, else by name. */
function resolveLink<T extends NoteRef>(value: unknown, notes: readonly T[]): T | undefined {
  const target = linkName(value)?.toLowerCase();
  if (target === undefined) return undefined;
  return notes.find((n) =>
    target.includes("/")
      ? stripMd(n.path).toLowerCase() === target
      : n.name.toLowerCase() === target,
  );
}

function linkValues(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function mostCommonDir(paths: readonly string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const p of paths) counts.set(dirname(p), (counts.get(dirname(p)) ?? 0) + 1);
  const sorted = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return sorted[0]?.[0];
}

function isCreature(fm: Record<string, unknown>): boolean {
  const s = fm.statblock;
  return fm["bts-type"] === "creature" || s === true || s === "true" || s === "inline";
}

async function readOrNull(vault: VaultAdapter, path: string): Promise<string | null> {
  try {
    return await vault.read(path);
  } catch {
    return null;
  }
}

function asSession(base: CampaignContext, path: string): SessionRef {
  const known = base.sessions.find((s) => s.path === path);
  if (known) return known;
  const raw = Number(noteName(path).replace(/\D+/g, ""));
  return {
    path,
    name: noteName(path),
    fm: {},
    number: Number.isFinite(raw) ? raw : 0,
    status: undefined,
  };
}

/** The last played session below the target, else the highest below it. */
function pickPrevious(base: CampaignContext, targetNumber: number): SessionRef | null {
  const below = base.sessions.filter((s) => s.number < targetNumber);
  return [...below].reverse().find((s) => s.status === "played") ?? below[below.length - 1] ?? null;
}

function sectionText(lines: string[]): string {
  return lines.length === 1 && isPlaceholder(lines[0]?.trim() ?? "") ? "" : lines.join("\n");
}

/** Read the target session and its neighbours. `sessionPath` null means "will be created". */
export async function loadPrepContext(
  vault: VaultAdapter,
  index: readonly NoteEntry[],
  base: CampaignContext,
  sessionPath: string | null,
): Promise<PrepContext> {
  const session = sessionPath === null ? null : asSession(base, sessionPath);
  const sessionText = sessionPath === null ? null : await readOrNull(vault, sessionPath);
  const last = base.sessions[base.sessions.length - 1]?.number ?? 0;
  const previous = pickPrevious(base, session ? session.number : last + 1);
  const previousText = previous ? await readOrNull(vault, previous.path) : null;

  const recap = sectionText(previousText === null ? [] : readOpenSection(previousText, "Recap"));
  const strongStart = sectionText(
    sessionText === null ? [] : readSection(sessionText, "Strong start"),
  );
  const seeds = (sessionText === null ? [] : readSection(sessionText, "Scenes"))
    .filter((l) => /^\s*(?:[-*]|\d+\.)\s/.test(l))
    .map((l) => l.replace(/^\s*(?:[-*]|\d+\.)\s+/, "").trim())
    .filter((l) => l !== "" && !isPlaceholder(l));
  const carried = (sessionText === null ? [] : listSecrets(sessionText))
    .filter((s) => !s.done && !isPlaceholder(s.text.trim()))
    .map((s) => ({ id: s.id, text: s.text }));

  const touched = linkValues(previous?.fm["bts-threads"]).flatMap((v) => {
    const t = resolveLink(v, base.threads);
    return t ? [t.path] : [];
  });
  const threads: PrepThread[] = base.threads
    .filter((t) => t.fm["bts-status"] !== "resolved")
    .map((t) => ({
      ...t,
      status: typeof t.fm["bts-status"] === "string" ? t.fm["bts-status"] : "open",
      touchedLast: touched.includes(t.path),
    }))
    .sort((a, b) => Number(b.touchedLast) - Number(a.touchedLast) || byName(a, b));

  const lastNpcs = linkValues(previous?.fm["bts-npcs"]).flatMap((v) => {
    const n = resolveLink(v, base.npcs);
    return n ? [n] : [];
  });

  const creatures = index
    .filter((n) => isCreature(n.frontmatter))
    .map(toRef)
    .sort(byName);

  const campaigns = findCampaigns(index);
  const own = index.filter(
    (n) =>
      n.frontmatter["bts-type"] === "encounter" &&
      resolveCampaign(n, campaigns)?.campaign.path === base.campaign.path,
  );
  const encounters: PrepEncounter[] = own
    .map(toRef)
    .sort(byName)
    .map((e) => ({
      ...e,
      sessionPath: resolveLink(e.fm["bts-session"], base.sessions)?.path ?? null,
    }));
  const prefix = base.campaign.folder === "" ? "" : `${base.campaign.folder}/`;
  const encounterFolder = mostCommonDir(own.map((n) => n.path)) ?? `${prefix}encounters`;

  return {
    base,
    session,
    sessionText,
    previous,
    recap,
    strongStart,
    seeds,
    carried,
    threads,
    lastNpcs,
    creatures,
    encounters,
    encounterFolder,
  };
}
