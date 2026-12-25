function withoutMd(path: string): string {
  return path.replace(/\.md$/i, "");
}

function baseName(path: string): string {
  return withoutMd(path.slice(path.lastIndexOf("/") + 1));
}

/**
 * The shortest unambiguous wikilink for a note: the bare name when no other path in `allPaths`
 * shares it, else the full path without `.md`.
 */
export function linkFor(path: string, allPaths: readonly string[]): string {
  const name = baseName(path);
  const lower = name.toLowerCase();
  const same = allPaths.filter(
    (p) => p.toLowerCase().endsWith(".md") && baseName(p).toLowerCase() === lower,
  );
  const unique = same.every((p) => p === path);
  return unique ? `[[${name}]]` : `[[${withoutMd(path)}]]`;
}

/** A wikilink in the double-quoted form the vault standard requires in frontmatter. */
export function quoteLink(link: string): string {
  return `"${link}"`;
}

/**
 * The target text of a link value: `"[[A|b]]"` gives `A`. An unquoted `[[A]]` is read by YAML 1.1
 * as nested arrays, so single-item arrays are unwrapped first. Returns null for anything else.
 */
export function linkName(value: unknown): string | null {
  let v = value;
  let unwrapped = false;
  while (Array.isArray(v) && v.length === 1) {
    v = v[0];
    unwrapped = true;
  }
  if (typeof v !== "string") return null;
  // Unquoted `[[A]]` arrives as `[["A"]]`: the brackets are gone, the text is the target.
  const inner = /^\s*\[\[([\s\S]*?)\]\]\s*$/.exec(v)?.[1] ?? (unwrapped ? v : undefined);
  if (inner === undefined) return null;
  const target = inner.split("|")[0]?.split("#")[0]?.trim() ?? "";
  return target === "" ? null : target;
}
