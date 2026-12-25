import type { IntakeCharacter, Result } from "./types";

const KEYS = [
  "v",
  "character",
  "player",
  "class",
  "species",
  "level",
  "hp",
  "ac",
  "modifier",
  "district",
  "pronouns",
  "age",
  "background",
  "bond",
  "want",
  "connection",
] as const;

const SHORT = [
  "character",
  "player",
  "class",
  "species",
  "district",
  "pronouns",
  "background",
] as const;
const LONG = ["bond", "want", "connection"] as const;
const SHORT_MAX = 80;
const LONG_MAX = 600;

const INTS = {
  level: [1, 20],
  hp: [1, 999],
  ac: [1, 40],
  modifier: [-10, 20],
  age: [1, 999],
} as const;

/** Collapse every run of whitespace (newlines included) to one space and trim. */
function flatten(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Parse the signed payload text into a character. Exact key set, strings flattened to one line,
 * length caps and integer ranges mirror the site. Never throws.
 */
export function parsePayload(text: string): Result<IntakeCharacter> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "The payload is not JSON." };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { ok: false, error: "The payload is not an object." };
  }
  const d = data as Record<string, unknown>;
  const keys = Object.keys(d);
  if (keys.length !== KEYS.length || !KEYS.every((k) => k in d)) {
    return { ok: false, error: "The payload has missing or extra keys." };
  }
  if (d["v"] !== 1) return { ok: false, error: "Unsupported payload version." };

  const out: Record<string, string | number> = {};
  for (const k of [...SHORT, ...LONG]) {
    const raw = d[k];
    if (typeof raw !== "string") return { ok: false, error: `${k} is not text.` };
    const value = flatten(raw);
    const max = (LONG as readonly string[]).includes(k) ? LONG_MAX : SHORT_MAX;
    if (value.length > max) return { ok: false, error: `${k} is too long.` };
    if (value === "" && k !== "connection") return { ok: false, error: `${k} is empty.` };
    out[k] = value;
  }
  for (const [k, [min, max]] of Object.entries(INTS)) {
    const raw = d[k];
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < min || raw > max) {
      return { ok: false, error: `${k} is not a whole number from ${min} to ${max}.` };
    }
    out[k] = raw;
  }
  return { ok: true, value: out as unknown as IntakeCharacter };
}
