import { parseNote } from "../../frontmatter";

const RESERVED = new Set(["true", "false", "yes", "no", "on", "off", "null", "y", "n"]);

function scalar(v: unknown): string {
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const s = typeof v === "string" ? v : String(v);
  return /^[a-z][a-z0-9-]*$/.test(s) && !RESERVED.has(s) ? s : JSON.stringify(s);
}

/** YAML lines for new frontmatter entries, each ending in `eol`. Empty values are not emitted. */
export function emitEntries(entries: [string, unknown][], eol: string): string {
  let out = "";
  for (const [key, value] of entries) {
    if (value === undefined || value === "") continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      out += `${key}:${eol}`;
      for (const item of value) out += `  - ${scalar(item)}${eol}`;
    } else {
      out += `${key}: ${scalar(value)}${eol}`;
    }
  }
  return out;
}

const SPLIT = /^(---[ \t]*\r?\n[\s\S]*?)(\r?\n)?(---[ \t]*(?:\r?\n|$))/;

/**
 * Insert `entries` as new lines before the closing `---` of the frontmatter and append `body`
 * after the existing text. Existing bytes are never changed. Null when there is no parsable
 * frontmatter block.
 */
export function patchNote(text: string, entries: [string, unknown][], body: string): string | null {
  if (parseNote(text).frontmatter === null) return null;
  const match = SPLIT.exec(text);
  if (!match) return null;
  const eol = /\r?\n/.exec(text)?.[0] ?? "\n";
  const insertAt = (match[1] ?? "").length + (match[2] ?? "").length;
  const lines = emitEntries(entries, eol);
  let out = text.slice(0, insertAt) + lines + text.slice(insertAt);
  if (body !== "") {
    if (!out.endsWith("\n")) out += eol;
    out += eol + body.replace(/\n/g, eol);
  }
  return out;
}
