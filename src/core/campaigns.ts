import type { NoteEntry } from "./note-index";

export interface Campaign {
  /** The `bts-id`, or the folder slug when the note has none. */
  id: string;
  /** The campaign note's file name without `.md`. */
  name: string;
  path: string;
  folder: string;
  status?: string;
  system?: string;
  /** The note has no usable `bts-id`; `id` is a slug of its folder. */
  missingId?: true;
  /** Another campaign note has the same id. */
  duplicateId?: true;
}

export type ResolvedVia = "bts-campaign" | "folder" | "only-campaign";

export interface Resolution {
  campaign: Campaign;
  via: ResolvedVia;
}

function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function stripMd(path: string): string {
  return path.toLowerCase().endsWith(".md") ? path.slice(0, -3) : path;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Every note with `bts-type: campaign`, sorted by name. */
export function findCampaigns(index: readonly NoteEntry[]): Campaign[] {
  const campaigns: Campaign[] = [];
  for (const { path, frontmatter } of index) {
    if (frontmatter["bts-type"] !== "campaign") continue;
    const name = stripMd(basename(path));
    const folder = dirname(path);
    const declared = text(frontmatter["bts-id"]);
    const campaign: Campaign = {
      id: declared ?? (slugify(basename(folder) || name) || "campaign"),
      name,
      path,
      folder,
    };
    const status = text(frontmatter["bts-status"]);
    const system = text(frontmatter["bts-system"]);
    if (status) campaign.status = status;
    if (system) campaign.system = system;
    if (declared === undefined) campaign.missingId = true;
    campaigns.push(campaign);
  }
  const counts = new Map<string, number>();
  for (const c of campaigns) counts.set(c.id, (counts.get(c.id) ?? 0) + 1);
  for (const c of campaigns) if ((counts.get(c.id) ?? 0) > 1) c.duplicateId = true;
  return campaigns.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
}

/**
 * The link text of a `bts-campaign` value. A quoted wikilink is a string; an unquoted one is read
 * by YAML 1.1 (and by Obsidian) as nested arrays holding the inner text.
 */
function linkText(value: unknown): string | undefined {
  let v = value;
  while (Array.isArray(v) && v.length === 1) v = v[0];
  return typeof v === "string" ? v : undefined;
}

function linkTarget(raw: string): string {
  const inner = /^\s*\[\[([\s\S]*?)\]\]\s*$/.exec(raw)?.[1] ?? raw;
  const target = inner.split("|")[0]?.split("#")[0] ?? "";
  return stripMd(target.trim().replace(/^\/+/, "")).toLowerCase();
}

function byLink(link: string, campaigns: readonly Campaign[]): Campaign | undefined {
  const target = linkTarget(link);
  if (target === "") return undefined;
  const exact = campaigns.filter((c) => stripMd(c.path).toLowerCase() === target);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return undefined;
  const tail = campaigns.filter((c) => stripMd(c.path).toLowerCase().endsWith(`/${target}`));
  return tail.length === 1 ? tail[0] : undefined;
}

function byFolder(path: string, campaigns: readonly Campaign[]): Campaign | undefined {
  let dir = dirname(path);
  for (;;) {
    const here = campaigns.filter((c) => c.folder === dir);
    const self = here.find((c) => c.path === path);
    if (self) return self;
    if (here.length === 1) return here[0];
    // Two campaign notes in the nearest folder: that folder is ambiguous, so do not climb past it.
    if (here.length > 1 || dir === "") return undefined;
    dir = dirname(dir);
  }
}

/**
 * The reader rule of the vault standard: the note's `bts-campaign` link, else the nearest
 * ancestor folder holding a campaign note, else the only campaign in the vault.
 * Lenient: a link that points nowhere, or at several notes, falls through to the next rule.
 */
export function resolveCampaign(
  note: NoteEntry,
  campaigns: readonly Campaign[],
): Resolution | null {
  const link = linkText(note.frontmatter["bts-campaign"]);
  if (link !== undefined) {
    const campaign = byLink(link, campaigns);
    if (campaign) return { campaign, via: "bts-campaign" };
  }
  const nearest = byFolder(note.path, campaigns);
  if (nearest) return { campaign: nearest, via: "folder" };
  const only = campaigns.length === 1 ? campaigns[0] : undefined;
  return only ? { campaign: only, via: "only-campaign" } : null;
}

/**
 * The active campaign. A vault with one campaign needs no stored choice; with several, the
 * stored id is used; an id that no longer exists gives none.
 */
export function getActiveCampaign(
  campaigns: readonly Campaign[],
  storedId: string | null,
): Campaign | null {
  if (campaigns.length === 1) return campaigns[0] ?? null;
  if (storedId === null) return null;
  return campaigns.find((c) => c.id === storedId) ?? null;
}
