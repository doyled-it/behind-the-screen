/**
 * One definition of "invisible": control characters, format characters and default-ignorable code
 * points. Newline and tab stay, and so does one U+FE0E or U+FE0F (a second in a row goes).
 */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u;
const KEEP = new Set(["\n", "\t"]);
const SELECTORS = new Set(["\ufe0e", "\ufe0f"]);

export function stripInvisible(s: string): string {
  let out = "";
  let lastKeptSelector = false;
  for (const ch of s) {
    if (KEEP.has(ch)) {
      out += ch;
      lastKeptSelector = false;
    } else if (SELECTORS.has(ch)) {
      if (!lastKeptSelector) out += ch;
      lastKeptSelector = true;
    } else if (!INVISIBLE.test(ch)) {
      out += ch;
      lastKeptSelector = false;
    }
  }
  return out;
}
