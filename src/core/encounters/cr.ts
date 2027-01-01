import { XP_BY_CR } from "./srd";

const XP = new Map(XP_BY_CR);

/** The XP the SRD table gives for a CR, or undefined when the CR is not in the table. */
export function xpForCr(cr: number): number | undefined {
  return XP.get(cr);
}

const FRACTIONS: Record<string, number> = { "1/8": 0.125, "1/4": 0.25, "1/2": 0.5 };

/**
 * Read a challenge rating as a number. Accepts a number or text such as `"1/4"`, `".25"`,
 * `"CR 2"` or `"2 (450 XP)"`. Returns a CR that is in the SRD table, or undefined.
 */
export function parseCr(value: unknown): number | undefined {
  let n: number | undefined;
  if (typeof value === "number") {
    n = value;
  } else if (typeof value === "string") {
    const text = value
      .trim()
      .replace(/^cr\s*/i, "")
      .replace(/\s*\(.*\)\s*$/, "")
      .trim();
    if (/^\d+\/\d+$/.test(text)) n = FRACTIONS[text];
    else if (/^(\d+\.?\d*|\.\d+)$/.test(text)) n = Number(text);
  }
  return n !== undefined && XP.has(n) ? n : undefined;
}

/** A CR the way a stat block writes it: `1/8`, `1/4`, `1/2` or a whole number. */
export function formatCr(cr: number): string {
  if (cr === 0.125) return "1/8";
  if (cr === 0.25) return "1/4";
  if (cr === 0.5) return "1/2";
  return String(cr);
}
