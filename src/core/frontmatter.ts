import { parse } from "yaml";

export interface ParsedNote {
  /** The parsed frontmatter object, or null when the note has none or it did not parse. */
  frontmatter: Record<string, unknown> | null;
  /** The text after the frontmatter block (the whole text when there is no block). */
  body: string;
  /** Set when a frontmatter block exists but is not valid YAML or not a mapping. */
  parseError?: string;
}

/** Matches the frontmatter block at the start of a note. Group 1 is the YAML text. */
export const FRONTMATTER_BLOCK = /^---[ \t]*\r?\n([\s\S]*?)(?:\r?\n)?---[ \t]*(?:\r?\n|$)/;

/**
 * Split a note into frontmatter and body. YAML is read as version 1.1 so that an unquoted
 * `2026-12-19` becomes a Date and an unquoted `[[Link]]` becomes nested arrays, which is what
 * Dataview sees. The vault standard quotes both, and the validator reports the ones that are not.
 * Never throws: a bad block yields `frontmatter: null` and a `parseError`.
 */
export function parseNote(text: string): ParsedNote {
  const match = FRONTMATTER_BLOCK.exec(text);
  if (!match) return { frontmatter: null, body: text };
  const body = text.slice(match[0].length);
  try {
    const value: unknown = parse(match[1] ?? "", { version: "1.1" });
    if (value === null || value === undefined) return { frontmatter: {}, body };
    if (typeof value !== "object" || Array.isArray(value)) {
      return { frontmatter: null, body, parseError: "Frontmatter is not a key-value mapping." };
    }
    return { frontmatter: value as Record<string, unknown>, body };
  } catch (error) {
    return {
      frontmatter: null,
      body,
      parseError: error instanceof Error ? error.message : String(error),
    };
  }
}
