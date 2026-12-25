/** Tolerant readers for Strong Start frontmatter. All are pure and none throw. */

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date);
}

/** A non-empty trimmed string, or a finite number as text. */
export function asText(v: unknown): string | undefined {
  if (typeof v === "string") {
    const t = v.trim();
    return t === "" ? undefined : t;
  }
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

/** A finite number, or a numeric string such as "4". */
export function asNumber(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/** An array as is, undefined or null as empty, anything else as a list of one. */
export function asList(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (v === undefined || v === null) return [];
  return [v];
}

function itemText(v: unknown): string | undefined {
  if (Array.isArray(v)) {
    const inner = v.map(itemText).filter((s): s is string => s !== undefined);
    return `[${inner.join(", ")}]`;
  }
  if (isRecord(v)) {
    const parts = Object.entries(v).map(([k, val]) => {
      const t = itemText(val);
      return t === undefined ? k : `${k}: ${t}`;
    });
    return parts.length === 0 ? undefined : parts.join(", ");
  }
  return asText(v);
}

/** Each list item as text, by the Strong Start rules. Empty items are dropped. */
export function readTextList(v: unknown): string[] {
  return asList(v)
    .map(itemText)
    .filter((s): s is string => s !== undefined);
}

/** A `YYYY-MM-DD` string from a Date (UTC fields) or a real calendar date string. */
export function asIsoDate(v: unknown): string | undefined {
  if (v instanceof Date) {
    return Number.isNaN(v.getTime()) ? undefined : v.toISOString().slice(0, 10);
  }
  if (typeof v !== "string") return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  const ok =
    date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
  return ok ? v.trim() : undefined;
}

/** A `[[link]]` string, or the nested array YAML 1.1 makes of an unquoted one. */
export function asWikilink(v: unknown): string | undefined {
  if (typeof v === "string") {
    const t = v.trim();
    return /^\[\[[^[\]\n]+\]\]$/.test(t) ? t : undefined;
  }
  if (Array.isArray(v) && v.length === 1 && Array.isArray(v[0]) && v[0].length === 1) {
    const inner: unknown = v[0][0];
    if (typeof inner === "string" && inner.trim() !== "" && !/[[\]\n]/.test(inner)) {
      return `[[${inner.trim()}]]`;
    }
  }
  return undefined;
}

/**
 * Strong Start's id derivation (cyrb53). It matches the MIT-licensed `src/lib/id.ts` in
 * leethobbit/obsidian-strong-start-plugin, so that carried secrets keep one id.
 */
export function textId(prefix: string, text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507);
  a ^= Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507);
  b ^= Math.imul(a ^ (a >>> 13), 3266489909);
  return `${prefix}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The file name without folders and without `.md`. */
export function basename(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.toLowerCase().endsWith(".md") ? name.slice(0, -3) : name;
}

export function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

export interface Secret {
  id: string;
  text: string;
  revealed: boolean;
  archived: boolean;
  note?: string;
}

const SECRET_ID = /^[A-Za-z0-9][A-Za-z0-9-]*$/;

/** Secrets as Strong Start reads them: bare strings or records. Duplicate ids keep the first. */
export function readSecrets(v: unknown): Secret[] {
  const out: Secret[] = [];
  const seen = new Set<string>();
  for (const item of asList(v)) {
    let record: Record<string, unknown>;
    if (typeof item === "string") record = { text: item };
    else if (isRecord(item)) record = item;
    else continue;
    const text = asText(record.text) ?? "";
    const declared = asText(record.id);
    let id: string;
    if (declared !== undefined && SECRET_ID.test(declared)) id = declared;
    else if (text !== "") id = textId("s", text);
    else continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const secret: Secret = {
      id,
      text,
      revealed: record.revealed === true,
      archived: record.archived === true,
    };
    const note = asText(record.note);
    if (note !== undefined) secret.note = note;
    out.push(secret);
  }
  return out;
}
