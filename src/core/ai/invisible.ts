/**
 * One definition of "invisible": control characters, format characters, default-ignorable code
 * points, noncharacters and the blank braille pattern. Newline and tab stay. U+FE0E and U+FE0F stay
 * only right after a symbol they can change, so they cannot carry hidden bits between letters.
 */
const INVISIBLE =
  /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\p{Noncharacter_Code_Point}\u2800]/u;
const KEEP = new Set(["\n", "\t"]);
const SELECTORS = new Set(["\ufe0e", "\ufe0f"]);
const SELECTABLE = /[\p{Extended_Pictographic}0-9#*]/u;

export function stripInvisible(s: string): string {
  let out = "";
  let previous = "";
  for (const ch of s) {
    if (KEEP.has(ch)) out += ch;
    else if (SELECTORS.has(ch)) {
      if (SELECTABLE.test(previous)) out += ch;
    } else if (!INVISIBLE.test(ch)) out += ch;
    previous = ch;
  }
  return out;
}
