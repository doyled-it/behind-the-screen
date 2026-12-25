export interface NormalizedLevel {
  level: number;
  /** Set when the written level was changed to fit the 1 to 20 whole-number range. */
  adjusted?: "rounded" | "capped";
}

/**
 * Read a character level from a number or numeric text. A fractional level rounds down and a level
 * above 20 counts as 20; each says so in `adjusted`. Anything that is not a level of at least 1
 * gives undefined.
 */
export function normalizeLevel(raw: unknown): NormalizedLevel | undefined {
  let n: number;
  if (typeof raw === "number") n = raw;
  else if (typeof raw === "string" && raw.trim() !== "") n = Number(raw);
  else return undefined;
  if (!Number.isFinite(n)) return undefined;
  const whole = Math.floor(n);
  if (whole < 1) return undefined;
  if (whole > 20) return { level: 20, adjusted: "capped" };
  return whole === n ? { level: whole } : { level: whole, adjusted: "rounded" };
}
