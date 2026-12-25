import { Document, Scalar, YAMLSeq, isMap, isSeq, parseDocument } from "yaml";

export type FmValue = string | number | boolean;

export interface FmPatch {
  set?: Record<string, FmValue>;
  addToList?: Record<string, string[]>;
  remove?: string[];
}

const BLOCK = /^---[ \t]*\r?\n([\s\S]*?)(?:\r?\n)?---[ \t]*(?:\r?\n|$)/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function scalar(value: FmValue): Scalar {
  const node = new Scalar(value);
  if (typeof value === "string" && (value.startsWith("[[") || DATE.test(value))) {
    node.type = Scalar.QUOTE_DOUBLE;
  }
  return node;
}

function itemKey(item: unknown): string {
  const raw: unknown = item instanceof Scalar ? (item.value as unknown) : item;
  let v: unknown = raw;
  while (Array.isArray(v) && v.length === 1) v = v[0];
  return String(v)
    .trim()
    .replace(/^\[\[|\]\]$/g, "")
    .toLowerCase();
}

function isEmpty(value: FmValue): boolean {
  return value === "";
}

function apply(doc: Document, patch: FmPatch): boolean {
  let changed = false;
  for (const key of patch.remove ?? []) {
    if (doc.has(key)) {
      doc.delete(key);
      changed = true;
    }
  }
  for (const [key, value] of Object.entries(patch.set ?? {})) {
    if (isEmpty(value)) {
      if (doc.has(key)) {
        doc.delete(key);
        changed = true;
      }
      continue;
    }
    const current = doc.get(key, true);
    if (current instanceof Scalar && current.value === value) continue;
    doc.set(key, scalar(value));
    changed = true;
  }
  for (const [key, items] of Object.entries(patch.addToList ?? {})) {
    const current = doc.get(key, true);
    const existing: unknown[] = isSeq(current)
      ? current.items
      : current instanceof Scalar && current.value !== null && current.value !== ""
        ? [current]
        : [];
    const seen = new Set(existing.map(itemKey));
    const fresh = items.filter((item) => {
      const k = itemKey(item);
      if (k === "" || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (fresh.length === 0) continue;
    if (isSeq(current)) {
      for (const item of fresh) current.add(scalar(item));
    } else {
      const seq = new YAMLSeq<unknown>();
      for (const item of existing) seq.add(item);
      for (const item of fresh) seq.add(scalar(item));
      doc.set(key, seq);
    }
    changed = true;
  }
  return changed;
}

/**
 * Patch keys of a note's frontmatter, leaving every untouched line as written. Edits go through
 * the YAML document API (version 1.1, like the reader). Never throws: an unparseable block comes
 * back unchanged. A patch that changes nothing returns the text byte-identical.
 */
export function patchFrontmatter(text: string, patch: FmPatch): string {
  try {
    const crlf = text.includes("\r\n");
    const eol = crlf ? "\r\n" : "\n";
    const match = BLOCK.exec(text);
    const source = match ? (match[1] ?? "") : "";
    let doc: Document = parseDocument(source, { version: "1.1" });
    if (doc.errors.length > 0) return text;
    if (doc.contents === null) doc = new Document({}, { version: "1.1" });
    else if (!isMap(doc.contents)) return text;
    if (!apply(doc, patch)) return text;
    let yamlText = doc.toString({ lineWidth: 0 }).replace(/\n$/, "");
    if (crlf) yamlText = yamlText.replace(/\n/g, "\r\n");
    if (match) {
      const afterBlock = text.slice(match[0].length);
      const closing = /(\r?\n|)$/.exec(match[0])?.[1] ?? "";
      const lead = yamlText === "" ? "" : yamlText + eol;
      return `---${eol}${lead}---${closing}${afterBlock}`;
    }
    if (yamlText === "") return text;
    return `---${eol}${yamlText}${eol}---${eol}${text}`;
  } catch {
    return text;
  }
}
