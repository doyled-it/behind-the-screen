import { resolveCampaign, type Campaign } from "../campaigns";
import { parseCr } from "../encounters/cr";
import { creatureFromEntry } from "../encounters/creatures";
import { estimateHomebrewCr, type HomebrewEstimate } from "../encounters/estimate";
import type { NoteEntry } from "../note-index";

export interface CatalogCreature {
  name: string;
  path: string;
  /** The published CR, when the note has a readable one. */
  cr?: number;
  /** The published XP, when the note has a readable one. */
  xp?: number;
  /** Present only when the note has neither `cr` nor `xp`. */
  estimate?: HomebrewEstimate;
  statHp?: number;
  hpRange?: { min: number; max: number };
  lairActions: string[];
}

const hasValue = (v: unknown): boolean =>
  v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");

function readXp(value: unknown): number | undefined {
  let n: number | undefined;
  if (typeof value === "number") n = value;
  else if (typeof value === "string" && value.trim() !== "") n = Number(value);
  return n !== undefined && Number.isFinite(n) && n >= 0 ? n : undefined;
}

function readHp(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : undefined;
  if (typeof value === "string") {
    const m = /^\s*(\d+)/.exec(value);
    return m ? Number(m[1]) : undefined;
  }
  return undefined;
}

/** The least and most HP from `NdM + K` text, such as `2d8 + 2` or `13 (2d8 + 4)`. */
export function hpRange(text: string): { min: number; max: number } | undefined {
  const m = /(\d+)\s*d\s*(\d+)(?:\s*([+-])\s*(\d+))?/i.exec(text);
  if (!m) return undefined;
  const n = Number(m[1]);
  const sides = Number(m[2]);
  const k = m[4] === undefined ? 0 : (m[3] === "-" ? -1 : 1) * Number(m[4]);
  if (n < 1 || sides < 1) return undefined;
  return { min: Math.max(1, n + k), max: Math.max(1, n * sides + k) };
}

function lairActionNames(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  const out: string[] = [];
  for (const e of list) {
    if (typeof e === "string" && e.trim() !== "") out.push(e.trim());
    else if (e && typeof e === "object") {
      const name = (e as { name?: unknown }).name;
      if (typeof name === "string" && name.trim() !== "") out.push(name.trim());
    }
  }
  return out;
}

/** The creature notes the DM can pick from for this campaign, sorted by name. */
export function creatureCatalog(
  index: readonly NoteEntry[],
  campaign: Campaign,
  campaigns: readonly Campaign[],
): CatalogCreature[] {
  const out: CatalogCreature[] = [];
  for (const entry of index) {
    if (entry.frontmatter["bts-type"] === "pc") continue;
    const base = creatureFromEntry(entry);
    if (!base) continue;
    const resolved = resolveCampaign(entry, campaigns);
    if (resolved && resolved.campaign.id !== campaign.id) continue;
    const fm = entry.frontmatter;
    const c: CatalogCreature = {
      name: base.name,
      path: entry.path,
      lairActions: lairActionNames(fm["lair_actions"]),
    };
    const cr = parseCr(fm["cr"]);
    if (cr !== undefined) c.cr = cr;
    const xp = readXp(fm["xp"]);
    if (xp !== undefined) c.xp = xp;
    if (!hasValue(fm["cr"]) && !hasValue(fm["xp"])) {
      const e = estimateHomebrewCr(fm);
      if (e.estimate) c.estimate = e;
    }
    const statHp = readHp(fm["hp"]);
    if (statHp !== undefined) c.statHp = statHp;
    const dice = typeof fm["hit_dice"] === "string" ? fm["hit_dice"] : undefined;
    const range =
      (dice !== undefined ? hpRange(dice) : undefined) ??
      (typeof fm["hp"] === "string" ? hpRange(fm["hp"]) : undefined);
    if (range) c.hpRange = range;
    out.push(c);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
}

/** The creature with this name, ignoring case and surrounding space. */
export function findInCatalog(
  catalog: readonly CatalogCreature[],
  name: string,
): CatalogCreature | undefined {
  const want = name.trim().toLowerCase();
  if (want === "") return undefined;
  return catalog.find((c) => c.name.toLowerCase() === want);
}
