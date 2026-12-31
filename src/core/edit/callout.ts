/**
 * Line-based edits inside a note's `bts-gm` callout and its open sections. Every function takes the
 * full note text and returns it with only the named part changed; line endings and the trailing
 * newline (or its absence) are kept.
 */

const SECRETS = "Secrets and clues";
const CALLOUT_START = /^>\s*\[!bts-gm\]/i;
const QUOTED_HEADING = /^>\s*##\s+(.+?)\s*$/;
const TASK = /^>\s*[-*]\s+\[([ xX])\]\s+(.*?)(?:\s+\^([A-Za-z0-9-]+))?\s*$/;

interface Doc {
  lines: string[];
  eol: string;
  trailing: boolean;
}

function split(text: string): Doc {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const trailing = /\r?\n$/.test(text);
  const lines = text.split(/\r?\n/);
  if (trailing) lines.pop();
  return { lines, eol, trailing };
}

function join(doc: Doc): string {
  return doc.lines.join(doc.eol) + (doc.trailing ? doc.eol : "");
}

function isBlankQuote(line: string): boolean {
  return /^>\s*$/.test(line);
}

function unquote(line: string): string {
  return line.replace(/^>\s?/, "");
}

function quote(line: string): string {
  return line.trim() === "" ? ">" : `> ${line}`;
}

function isPlaceholder(lines: string[]): boolean {
  if (lines.length !== 1) return false;
  const t = (lines[0] ?? "")
    .trim()
    .replace(/^(?:[-*]|\d+\.)\s+/, "")
    .replace(/^\[[ xX]\]\s+/, "")
    .replace(/\s+\^[A-Za-z0-9-]+$/, "")
    .trim();
  return t === "Not yet played." || /^<.*>$/.test(t);
}

/** The callout as `[start, end)` line indexes: the `[!bts-gm]` line and the quoted run after it. */
function findCallout(lines: string[]): [number, number] | null {
  const start = lines.findIndex((l) => CALLOUT_START.test(l));
  if (start === -1) return null;
  let end = start + 1;
  while (end < lines.length && (lines[end] ?? "").startsWith(">")) end++;
  return [start, end];
}

/** The section's heading line and its content range `[from, to)` inside the callout. */
function findSection(lines: string[], range: [number, number], heading: string) {
  const want = heading.trim().toLowerCase();
  for (let i = range[0] + 1; i < range[1]; i++) {
    const m = QUOTED_HEADING.exec(lines[i] ?? "");
    if (m?.[1]?.trim().toLowerCase() !== want) continue;
    let to = i + 1;
    while (to < range[1] && !QUOTED_HEADING.test(lines[to] ?? "")) to++;
    return { heading: i, from: i + 1, to };
  }
  return null;
}

function isListItem(line: string): boolean {
  return /^\s*([-*]|\d+\.)\s/.test(line);
}

/** The unquoted, non-blank lines under `## <heading>` in the first `bts-gm` callout. */
export function readSection(text: string, heading: string): string[] {
  const { lines } = split(text);
  const range = findCallout(lines);
  const section = range ? findSection(lines, range, heading) : null;
  if (!section) return [];
  return lines
    .slice(section.from, section.to)
    .filter((l) => !isBlankQuote(l))
    .map(unquote);
}

/** The non-blank lines of a top-level `## <heading>` section outside any callout. */
export function readOpenSection(text: string, heading: string): string[] {
  const { lines } = split(text);
  const want = heading.trim().toLowerCase();
  const at = lines.findIndex((l) => {
    const m = /^##\s+(.+?)\s*$/.exec(l);
    return m?.[1]?.trim().toLowerCase() === want;
  });
  if (at === -1) return [];
  const out: string[] = [];
  for (let i = at + 1; i < lines.length && !/^#{1,2}\s/.test(lines[i] ?? ""); i++) {
    if ((lines[i] ?? "").trim() !== "") out.push(lines[i] ?? "");
  }
  return out;
}

/**
 * Append `lines` under `## <heading>` in the first `bts-gm` callout. Creates the heading, and the
 * callout, when missing. A missing heading goes ahead of the `before` heading when that exists,
 * otherwise at the end of the callout. A placeholder section is replaced. Lines already in the section are
 * skipped, so repeating a call changes nothing.
 */
export function appendToSection(
  text: string,
  heading: string,
  lines: string[],
  before?: string,
): string {
  const doc = split(text);
  const range = findCallout(doc.lines);
  if (!range) {
    const fresh = lines.filter((l) => l.trim() !== "");
    if (fresh.length === 0) return text;
    if (doc.lines.length > 0) doc.lines.push("");
    doc.lines.push("> [!bts-gm]- GM notes", `> ## ${heading}`, ">", ...lines.map(quote));
    return join(doc);
  }
  const section = findSection(doc.lines, range, heading);
  if (!section) {
    const fresh = lines.filter((l) => l.trim() !== "");
    if (fresh.length === 0) return text;
    const ahead = before ? findSection(doc.lines, range, before) : null;
    if (ahead) {
      doc.lines.splice(ahead.heading, 0, `> ## ${heading}`, ">", ...lines.map(quote), ">");
      return join(doc);
    }
    let at = range[1];
    while (at > range[0] + 1 && isBlankQuote(doc.lines[at - 1] ?? "")) at--;
    doc.lines.splice(at, 0, ">", `> ## ${heading}`, ">", ...lines.map(quote));
    return join(doc);
  }
  const content = doc.lines.slice(section.from, section.to);
  const nonBlank = content.map((l, i) => [l, i] as const).filter(([l]) => !isBlankQuote(l));
  const existing = new Set(nonBlank.map(([l]) => unquote(l).trim()));
  const placeholder = isPlaceholder(nonBlank.map(([l]) => unquote(l)));
  const fresh = lines.filter((l) => l.trim() === "" || placeholder || !existing.has(l.trim()));
  while (fresh.length > 0 && fresh[0]?.trim() === "") fresh.shift();
  while (fresh.length > 0 && fresh[fresh.length - 1]?.trim() === "") fresh.pop();
  if (fresh.length === 0 || fresh.every((l) => l.trim() === "")) return text;
  const added = fresh.map(quote);
  if (nonBlank.length === 0) {
    const out = [">", ...added];
    if (section.to < range[1]) out.push(">");
    doc.lines.splice(section.from, section.to - section.from, ...out);
    return join(doc);
  }
  const firstAt = section.from + (nonBlank[0]?.[1] ?? 0);
  const lastAt = section.from + (nonBlank[nonBlank.length - 1]?.[1] ?? 0);
  if (placeholder) {
    doc.lines.splice(firstAt, lastAt - firstAt + 1, ...added);
    return join(doc);
  }
  const prev = unquote(doc.lines[lastAt] ?? "");
  const joinList = isListItem(prev) && isListItem(fresh[0] ?? "");
  doc.lines.splice(lastAt + 1, 0, ...(joinList ? [] : [">"]), ...added);
  return join(doc);
}

/**
 * Set the text of a top-level `## <heading>` section (the open part of a note). A placeholder is
 * replaced; otherwise `body` is appended as a new paragraph, unless it is already there.
 */
export function setOpenSection(text: string, heading: string, body: string): string {
  const doc = split(text);
  const bodyLines = body.trim().split(/\r?\n/);
  if (body.trim() === "") return text;
  const want = heading.trim().toLowerCase();
  const at = doc.lines.findIndex((l) => {
    const m = /^##\s+(.+?)\s*$/.exec(l);
    return m?.[1]?.trim().toLowerCase() === want;
  });
  if (at === -1) {
    if (doc.lines.length > 0) doc.lines.push("");
    doc.lines.push(`## ${heading}`, "", ...bodyLines);
    return join(doc);
  }
  let to = at + 1;
  while (to < doc.lines.length && !/^#{1,2}\s/.test(doc.lines[to] ?? "")) to++;
  const idx: number[] = [];
  for (let i = at + 1; i < to; i++) if ((doc.lines[i] ?? "").trim() !== "") idx.push(i);
  if (idx.length === 0) {
    doc.lines.splice(at + 1, 0, "", ...bodyLines);
    return join(doc);
  }
  const first = idx[0] ?? 0;
  const last = idx[idx.length - 1] ?? 0;
  const current = doc.lines.slice(first, last + 1);
  if (isPlaceholder(current)) {
    doc.lines.splice(first, last - first + 1, ...bodyLines);
    return join(doc);
  }
  const eol = doc.eol;
  if (current.join(eol).includes(bodyLines.join(eol))) return text;
  doc.lines.splice(last + 1, 0, "", ...bodyLines);
  return join(doc);
}

export interface Secret {
  id: string | null;
  text: string;
  done: boolean;
  /** Zero-based index of the task line in the note text. */
  line: number;
}

function secretsRange(lines: string[]) {
  const range = findCallout(lines);
  return range ? findSection(lines, range, SECRETS) : null;
}

/** The secret tasks under `## Secrets and clues` in the `bts-gm` callout. */
export function listSecrets(text: string): Secret[] {
  const { lines } = split(text);
  const section = secretsRange(lines);
  if (!section) return [];
  const out: Secret[] = [];
  for (let i = section.from; i < section.to; i++) {
    const m = TASK.exec(lines[i] ?? "");
    if (!m) continue;
    out.push({ id: m[3] ? m[3] : null, text: m[2] ?? "", done: m[1] !== " ", line: i });
  }
  return out;
}

/** Tick secrets by block id, or by line number for tasks without an id. */
export function tickSecrets(text: string, ids: string[], lines: number[] = []): string {
  const doc = split(text);
  const wantIds = new Set(ids);
  const wantLines = new Set(lines);
  for (const s of listSecrets(text)) {
    if (s.done) continue;
    if ((s.id !== null && wantIds.has(s.id)) || wantLines.has(s.line)) {
      doc.lines[s.line] = (doc.lines[s.line] ?? "").replace(/\[ \]/, "[x]");
    }
  }
  return join(doc);
}

function hash(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** `s-` plus six hex digits derived from `seed`, stepping on until it is not in `taken`. */
export function newSecretId(taken: ReadonlySet<string>, seed: string): string {
  let h = hash(seed);
  for (;;) {
    const id = `s-${(h & 0xffffff).toString(16).padStart(6, "0")}`;
    if (!taken.has(id)) return id;
    h = (h + 1) >>> 0;
  }
}

/**
 * Add unchecked secret tasks to the section. Ids already present are skipped, and so is an
 * id-less secret whose text is already there. Id-less secrets get a new block id.
 */
export function addSecrets(text: string, secrets: { id: string | null; text: string }[]): string {
  const current = listSecrets(text);
  const taken = new Set(current.flatMap((s) => (s.id ? [s.id] : [])));
  const texts = new Set(current.map((s) => s.text.trim()));
  const lines: string[] = [];
  for (const s of secrets) {
    if (s.id !== null ? taken.has(s.id) : texts.has(s.text.trim())) continue;
    const id = s.id ?? newSecretId(taken, s.text);
    taken.add(id);
    texts.add(s.text.trim());
    lines.push(`- [ ] ${s.text.trim()} ^${id}`);
  }
  return lines.length === 0 ? text : appendToSection(text, SECRETS, lines);
}
