import { resolveCampaign, type Campaign } from "../campaigns";
import type { NoteEntry } from "../note-index";
import type { PartyMemberInput } from "./types";

export interface PartyOptions {
  /** Keep only PC notes that resolve to this campaign. */
  campaign?: Campaign;
  /** The campaigns to resolve against. Defaults to [campaign]. */
  campaigns?: readonly Campaign[];
  /** Keep only these characters, matched case-insensitively on the character name. */
  names?: readonly string[];
}

/** The note's `name` key when it is a non-empty string, else its file name without `.md`. */
export function noteName(entry: NoteEntry): string {
  const name = entry.frontmatter["name"];
  if (typeof name === "string" && name.trim() !== "") return name.trim();
  const base = entry.path.slice(entry.path.lastIndexOf("/") + 1);
  return base.toLowerCase().endsWith(".md") ? base.slice(0, -3) : base;
}

/** A character still in the campaign: not `dead` or `retired`. The one rule every party uses. */
export function isActivePc(frontmatter: Record<string, unknown>): boolean {
  const status = frontmatter["bts-status"];
  return status !== "retired" && status !== "dead";
}

/** The party from PC notes. `level` is passed through raw; the engine reads it and warns. */
export function partyFromIndex(
  index: readonly NoteEntry[],
  options: PartyOptions = {},
): PartyMemberInput[] {
  const { campaign, names } = options;
  const wanted = names?.map((n) => n.trim().toLowerCase());
  const members: PartyMemberInput[] = [];
  for (const entry of index) {
    if (entry.frontmatter["bts-type"] !== "pc") continue;
    if (!isActivePc(entry.frontmatter)) continue;
    if (campaign) {
      const resolved = resolveCampaign(entry, options.campaigns ?? [campaign]);
      if (resolved?.campaign.id !== campaign.id) continue;
    }
    const name = noteName(entry);
    if (wanted && !wanted.includes(name.toLowerCase())) continue;
    members.push({ name, level: entry.frontmatter["level"] });
  }
  return members.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
}
