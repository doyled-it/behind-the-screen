import { resolveCampaign, type Campaign } from "../campaigns";
import type { NoteEntry } from "../note-index";

export interface NoteRef {
  path: string;
  name: string;
  fm: Record<string, unknown>;
}

export interface SessionRef extends NoteRef {
  number: number;
  status: "planned" | "prepped" | "played" | undefined;
}

type FolderKey = "session" | "npc" | "thread" | "loot" | "location" | "event";

export interface CampaignContext {
  campaign: Campaign;
  /** Every indexed note path in the campaign, including the campaign note. */
  allPaths: string[];
  /** Sorted by `number`. */
  sessions: SessionRef[];
  pcs: NoteRef[];
  npcs: NoteRef[];
  threads: NoteRef[];
  loot: NoteRef[];
  locations: NoteRef[];
  folders: Record<FolderKey, string>;
}

const FOLDER_DEFAULTS: Record<FolderKey, string> = {
  session: "sessions",
  npc: "npcs",
  thread: "threads",
  loot: "loot",
  location: "locations",
  event: "events",
};

function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

function noteName(path: string): string {
  const file = path.slice(path.lastIndexOf("/") + 1);
  return file.toLowerCase().endsWith(".md") ? file.slice(0, -3) : file;
}

function ref(note: NoteEntry): NoteRef {
  return { path: note.path, name: noteName(note.path), fm: note.frontmatter };
}

function sessionStatus(value: unknown): SessionRef["status"] {
  return value === "planned" || value === "prepped" || value === "played" ? value : undefined;
}

/** The most common directory of the paths; ties go to the first alphabetically. */
function commonDir(paths: readonly string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const p of paths) counts.set(dirname(p), (counts.get(dirname(p)) ?? 0) + 1);
  let best: string | undefined;
  let bestCount = 0;
  for (const [dir, n] of [...counts].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (n > bestCount) {
      best = dir;
      bestCount = n;
    }
  }
  return best;
}

/**
 * The notes of one campaign, grouped by type. A note belongs to the campaign when
 * `resolveCampaign` says so, so another campaign's notes are left out.
 */
export function buildContext(
  index: readonly NoteEntry[],
  campaign: Campaign,
  campaigns: readonly Campaign[],
): CampaignContext {
  const mine = index.filter((n) => resolveCampaign(n, campaigns)?.campaign.path === campaign.path);
  const ofType = (type: string) => mine.filter((n) => n.frontmatter["bts-type"] === type);

  const sessions: SessionRef[] = ofType("session")
    .flatMap((n) => {
      const raw = n.frontmatter["bts-session"];
      const number = typeof raw === "number" ? raw : Number(raw);
      if (raw === undefined || raw === null || raw === "" || !Number.isFinite(number)) return [];
      return [{ ...ref(n), number, status: sessionStatus(n.frontmatter["bts-status"]) }];
    })
    .sort((a, b) => a.number - b.number || a.path.localeCompare(b.path));

  const byName = (a: NoteRef, b: NoteRef) =>
    a.name.localeCompare(b.name) || a.path.localeCompare(b.path);
  const list = (type: string) => ofType(type).map(ref).sort(byName);

  const folderTypes: Record<FolderKey, string> = {
    session: "session",
    npc: "npc",
    thread: "thread",
    loot: "loot",
    location: "location",
    event: "event",
  };
  const folders = {} as Record<FolderKey, string>;
  for (const key of Object.keys(folderTypes) as FolderKey[]) {
    const dir = commonDir(ofType(folderTypes[key]).map((n) => n.path));
    const base = campaign.folder === "" ? "" : `${campaign.folder}/`;
    folders[key] = dir ?? `${base}${FOLDER_DEFAULTS[key]}`;
  }

  return {
    campaign,
    allPaths: mine.map((n) => n.path).sort(),
    sessions,
    pcs: list("pc"),
    npcs: list("npc"),
    threads: list("thread"),
    loot: list("loot"),
    locations: list("location"),
    folders,
  };
}
