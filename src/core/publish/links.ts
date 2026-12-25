/** A note that is part of the export, as a link target. */
export interface LinkTarget {
  slug: string;
  title: string;
}

export interface LinkContext {
  /** The vault path of the note being rewritten. */
  sourcePath: string;
  /**
   * The exported note a link target names, or null. The target is the text of the link without
   * a heading or block reference. A null answer drops the link.
   */
  resolve(target: string, sourcePath: string): LinkTarget | null;
}

export interface LinkCounts {
  /** Links that were kept, including embeds of exported notes that became links. */
  kept: number;
  /** Links that were removed with their text. */
  dropped: number;
  /** Embeds and images that were removed. */
  embedsDropped: number;
}

/** Characters that mark a finished link in the working text. They are stripped from the input. */
const OPEN = "\uE000";
const CLOSE = "\uE001";

function cleanText(text: string): string {
  return text
    .replace(/[[\]\\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Rewrite or remove every link and embed so that no private title can survive.
 *
 * A link stays only when it resolves to an exported note (it becomes `[text](bts-note:slug)`) or
 * is an http(s) address. Everything else is removed together with its text. Runs over the whole
 * text with no awareness of code spans, so a title inside inline code is still removed. Finished
 * links are held out of the later passes, so a hand-written `bts-note:` link is never trusted.
 */
export function rewriteLinks(
  input: string,
  ctx: LinkContext,
): { text: string; counts: LinkCounts } {
  const counts: LinkCounts = { kept: 0, dropped: 0, embedsDropped: 0 };
  const finished: string[] = [];
  const hold = (link: string): string => {
    if (selfCheck(link) !== null) {
      counts.dropped++;
      return "";
    }
    counts.kept++;
    finished.push(link);
    return `${OPEN}${finished.length - 1}${CLOSE}`;
  };
  const internal = (target: LinkTarget, text: string): string =>
    hold(`[${cleanText(text) || cleanText(target.title) || target.slug}](bts-note:${target.slug})`);

  let text = input.replace(/[\uE000\uE001]/g, "");

  // Wikilinks and wikilink embeds. A target may not span lines.
  text = text.replace(/(!?)\[\[((?:(?!\]\])[^\n])*)\]\]/g, (_all, bang: string, inner: string) => {
    const pipe = inner.indexOf("|");
    const rawTarget = pipe < 0 ? inner : inner.slice(0, pipe);
    const alias = pipe < 0 ? "" : inner.slice(pipe + 1);
    const hash = rawTarget.indexOf("#");
    const name = (hash < 0 ? rawTarget : rawTarget.slice(0, hash)).replace(/\\+$/, "").trim();
    const embed = bang === "!";
    const drop = (): string => {
      if (embed) counts.embedsDropped++;
      else counts.dropped++;
      return "";
    };
    if (name === "") return drop();
    if (embed && (hash >= 0 || /\.(?!md$)[a-z0-9]{1,6}$/i.test(name))) return drop();
    const target = ctx.resolve(name, ctx.sourcePath);
    if (!target) return drop();
    return internal(target, embed ? target.title : alias);
  });
  // An unclosed link, with or without the embed mark, goes to the end of the line.
  text = text.replace(/!?\[\[[^\n]*/g, () => {
    counts.dropped++;
    return "";
  });

  // Markdown images: inline, reference and shortcut forms, then an unclosed opener.
  const IMAGE = /!\[(?:[^[\]\n]|\[[^[\]\n]*\])*\](?:\((?:[^()\n]|\([^()\n]*\))*\)|\[[^\]\n]*\])?/g;
  text = text.replace(IMAGE, () => {
    counts.embedsDropped++;
    return "";
  });
  text = text.replace(/!\[[^\n]*/g, () => {
    counts.embedsDropped++;
    return "";
  });

  // Markdown links.
  const LINK = /\[((?:[^[\]\n]|\[[^[\]\n]*\])*)\]\(((?:[^()\n]|\([^()\n]*\))*)\)/g;
  text = text.replace(LINK, (_all, label: string, raw: string) => {
    const url = linkUrl(raw);
    const lower = url.toLowerCase();
    if (/^https?:\/\//.test(lower)) {
      const kept = `[${cleanText(label) || url}](${url})`;
      if (url === "" || /[\s<>]/.test(url)) {
        counts.dropped++;
        return "";
      }
      return hold(kept);
    }
    if (/^[a-z][a-z0-9+.-]*:/.test(lower) || url.startsWith("//") || url.startsWith("#")) {
      counts.dropped++;
      return "";
    }
    let path: string;
    try {
      path = decodeURIComponent(url);
    } catch {
      counts.dropped++;
      return "";
    }
    const hash = path.indexOf("#");
    path = (hash < 0 ? path : path.slice(0, hash)).trim();
    const target = path === "" ? null : ctx.resolve(path, ctx.sourcePath);
    if (!target) {
      counts.dropped++;
      return "";
    }
    return internal(target, label);
  });

  // Bare obsidian URLs, in an autolink or not.
  text = text.replace(/<?obsidian:\/\/[^\s<>]*>?/gi, () => {
    counts.dropped++;
    return "";
  });

  text = text.replace(new RegExp(`${OPEN}(\\d+)${CLOSE}`, "g"), (_all, n: string) => {
    return finished[Number(n)] ?? "";
  });
  return { text, counts };
}

function linkUrl(raw: string): string {
  const t = raw.trim();
  if (t.startsWith("<")) {
    const end = t.indexOf(">");
    return (end > 0 ? t.slice(1, end) : t.slice(1)).trim();
  }
  return t.split(/\s+/)[0] ?? "";
}

/**
 * Tidy what the removals leave behind: link reference definitions, trailing block ids, headings
 * and list items with nothing in them, whitespace-only lines and runs of blank lines.
 */
export function cleanup(text: string): string {
  return text
    .replace(/^[ \t]{0,3}\[(?!\^)[^\]\n]+\]:[ \t]*\S.*$/gm, "")
    .replace(/[ \t]+\^[A-Za-z0-9-]+[ \t]*$/gm, "")
    .replace(/^[ \t]*\^[A-Za-z0-9-]+[ \t]*$/gm, "")
    .replace(/^[ \t]*#{1,6}[ \t]*(?:#+[ \t]*)?$/gm, "")
    .replace(/^(?:[ \t]*>)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]*(?:\n|$)/gm, "")
    .replace(/^[ \t]+$/gm, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "")
    .replace(/\s+$/, "");
}

const LISTED_FENCE = /^(?:[ \t]|>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))*(?:`{3,}|~{3,})/m;

/**
 * The last check before a note is written. Returns the name of the first forbidden construct
 * found, or null. A note that fails is left out of the export.
 */
export function selfCheck(text: string): string | null {
  if (text.includes("%%")) return "%%";
  if (text.includes("<!--")) return "<!--";
  if (/\[!\s*bts-/i.test(text)) return "[!bts-";
  if (LISTED_FENCE.test(text)) return "code fence";
  if (text.includes("[[")) return "[[";
  if (text.includes("![")) return "![";
  if (/obsidian:\/\//i.test(text)) return "obsidian://";
  if (text.includes("<%")) return "<%";
  return null;
}
