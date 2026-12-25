import type { FrontmatterValue } from "./types";

/**
 * The frontmatter keys that may leave the vault, per note type. A key that is not listed is
 * dropped. The campaign note lists none: `system` and `status` travel under `campaign`.
 * `bts-player`, `bts-lines`, `bts-veils`, `bts-steps-done` and `bts-publish` appear nowhere.
 */
export const FRONTMATTER_ALLOWLIST: Record<string, readonly string[]> = {
  campaign: [],
  session: ["bts-session", "bts-status", "bts-played", "fc-date", "fc-end", "fc-calendar"],
  pc: ["bts-class", "bts-ancestry", "bts-role", "bts-status", "level"],
  npc: ["bts-role"],
  location: ["bts-kind"],
  faction: [],
  thread: ["bts-kind", "bts-status"],
  loot: ["bts-rarity"],
  event: ["fc-date", "fc-end", "fc-calendar", "fc-display-name"],
  encounter: [],
  creature: [],
  table: [],
};

/** The note types a bundle may hold, in the order the bundle sorts them. */
export const BUNDLE_TYPES: readonly string[] = Object.keys(FRONTMATTER_ALLOWLIST);

export const MAX_VALUE_LENGTH = 200;
/** C0 controls, DEL, zero width and direction marks, bidi embeddings and isolates, and the BOM. */
// eslint-disable-next-line no-control-regex -- the point is to match control characters
const CONTROL = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;

/** The rule for every string in a bundle: 200 characters at most, no control or bidi characters. */
export function isSafeText(value: string): boolean {
  return value.length <= MAX_VALUE_LENGTH && !CONTROL.test(value);
}

function allowedValue(value: unknown): FrontmatterValue | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string") return undefined;
  if (value.trim() === "" || !isSafeText(value)) {
    return undefined;
  }
  return value;
}

/**
 * Pick the publishable frontmatter of a note. Values must be strings (200 characters at most,
 * no control characters) or finite numbers; dates, lists, objects, booleans and null are dropped.
 * `dropped` names every key of the input that is not in `values`, sorted.
 */
export function pickFrontmatter(
  type: string,
  frontmatter: Record<string, unknown>,
): { values: Record<string, FrontmatterValue>; dropped: string[] } {
  const values: Record<string, FrontmatterValue> = {};
  const allowed = Object.prototype.hasOwnProperty.call(FRONTMATTER_ALLOWLIST, type)
    ? (FRONTMATTER_ALLOWLIST[type] ?? [])
    : [];
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(frontmatter, key)) continue;
    const value = allowedValue(frontmatter[key]);
    if (value !== undefined) values[key] = value;
  }
  const dropped = Object.keys(frontmatter)
    .filter((key) => !Object.prototype.hasOwnProperty.call(values, key))
    .sort();
  return { values, dropped };
}
