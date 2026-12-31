/** Reads the defensive fields of a creature note. Never throws. */

export interface Defenses {
  resist: string[];
  immune: string[];
  vulnerable: string[];
  nonmagicalOnly: string[];
}

const DAMAGE_TYPES = [
  "acid",
  "bludgeoning",
  "cold",
  "fire",
  "force",
  "lightning",
  "necrotic",
  "piercing",
  "poison",
  "psychic",
  "radiant",
  "slashing",
  "thunder",
];

export function parseAc(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") {
    const m = /\d+/.exec(value);
    return m ? Number(m[0]) : undefined;
  }
  if (Array.isArray(value)) return value.length > 0 ? parseAc(value[0]) : undefined;
  if (value && typeof value === "object") return parseAc((value as { ac?: unknown }).ac);
  return undefined;
}

function flatten(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.filter((v) => typeof v === "string").join("; ");
  return "";
}

function typesIn(segment: string): string[] {
  const words = segment.toLowerCase().match(/[a-z]+/g) ?? [];
  const out: string[] = [];
  for (const w of words) if (DAMAGE_TYPES.includes(w) && !out.includes(w)) out.push(w);
  return out;
}

function readList(value: unknown, nonmagical: string[]): string[] {
  const out: string[] = [];
  for (const segment of flatten(value).split(";")) {
    const types = typesIn(segment);
    const nm = /non-?magical/i.test(segment);
    for (const t of types) {
      if (!out.includes(t)) out.push(t);
      if (nm && !nonmagical.includes(t)) nonmagical.push(t);
    }
  }
  return out;
}

export function parseDefenses(resist: unknown, immune: unknown, vulnerable: unknown): Defenses {
  const nonmagicalOnly: string[] = [];
  return {
    resist: readList(resist, nonmagicalOnly),
    immune: readList(immune, nonmagicalOnly),
    vulnerable: readList(vulnerable, []),
    nonmagicalOnly,
  };
}
