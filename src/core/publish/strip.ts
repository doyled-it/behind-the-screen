/** How much of each kind of construct the sanitiser removed. */
export interface StripCounts {
  callouts: number;
  comments: number;
  htmlComments: number;
  codeBlocks: number;
  dynamic: number;
}

type Kind = keyof StripCounts;

interface Range {
  start: number;
  end: number;
  kind: Kind;
}

interface Line {
  text: string;
  /** Offset of the first character. */
  start: number;
  /** Offset just past the line break, or the text length for the last line. */
  next: number;
}

/** Kinds in the order the design spec lists the passes. Counting follows this order. */
const KINDS: readonly Kind[] = ["callouts", "comments", "htmlComments", "codeBlocks", "dynamic"];

function emptyCounts(): StripCounts {
  return { callouts: 0, comments: 0, htmlComments: 0, codeBlocks: 0, dynamic: 0 };
}

function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  for (;;) {
    const nl = text.indexOf("\n", start);
    if (nl < 0) {
      lines.push({ text: text.slice(start), start, next: text.length });
      return lines;
    }
    lines.push({ text: text.slice(start, nl), start, next: nl + 1 });
    start = nl + 1;
  }
}

/** A line that opens a hidden callout: quote and list prefixes, then `[!bts-` in any case. */
const CALLOUT_OPEN = /^((?:[ \t]|>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))*)\[![ \t]*bts-/i;
/** The leading run of whitespace and quote markers of a line. */
const QUOTE_PREFIX = /^(?:[ \t]*>)*[ \t]*/;

function countQuotes(prefix: string): number {
  let n = 0;
  for (const ch of prefix) if (ch === ">") n++;
  return n;
}

/**
 * Callouts of a type that starts with `bts-`. A block runs from its opener while each line is at
 * quote depth `d` or deeper, or is a non-empty lazy line after a non-empty line. A wholly blank
 * line, or an empty line of lower depth, ends it. This removes more than a strict reader would.
 */
function calloutRanges(text: string, lines: Line[]): Range[] {
  const ranges: Range[] = [];
  let i = 0;
  while (i < lines.length) {
    const open = CALLOUT_OPEN.exec((lines[i] as Line).text);
    if (!open) {
      i++;
      continue;
    }
    const depth = countQuotes(open[1] ?? "");
    let last = i;
    let previousHadText = true;
    for (let k = i + 1; k < lines.length; k++) {
      const line = (lines[k] as Line).text;
      if (line.trim() === "") break;
      const prefix = QUOTE_PREFIX.exec(line)?.[0] ?? "";
      const lineDepth = countQuotes(prefix);
      const hasText = line.slice(prefix.length).trim() !== "";
      if (lineDepth >= depth) {
        previousHadText = hasText;
      } else if (hasText && previousHadText) {
        previousHadText = true;
      } else {
        break;
      }
      last = k;
    }
    ranges.push({
      start: (lines[i] as Line).start,
      end: Math.min((lines[last] as Line).next, text.length),
      kind: "callouts",
    });
    i = last + 1;
  }
  return ranges;
}

/**
 * When the last range never closed, the markers are unbalanced and it is unknown which one the
 * author left open. Pairing them in order would show the text between later markers, so the
 * removal starts at the first marker instead.
 */
function failClosed(ranges: Range[], unterminated: boolean, textLength: number): Range[] {
  const first = ranges[0];
  if (!unterminated || !first || ranges.length < 2) return ranges;
  return [{ start: first.start, end: textLength, kind: first.kind }];
}

/** `open` to the next `close`, or to the end of the text when none follows. */
function delimitedRanges(
  text: string,
  open: string,
  close: string,
  kind: Kind,
  symmetric: boolean,
): Range[] {
  const ranges: Range[] = [];
  let unterminated = false;
  let from = 0;
  for (;;) {
    const start = text.indexOf(open, from);
    if (start < 0) break;
    const stop = text.indexOf(close, start + open.length);
    unterminated = stop < 0;
    const end = unterminated ? text.length : stop + close.length;
    ranges.push({ start, end, kind });
    from = end;
  }
  return failClosed(ranges, symmetric && unterminated, text.length);
}

const FENCE_OPEN = /^((?:[ \t]|>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))*)(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^((?:[ \t]*>)*)([ \t]*)(`{3,}|~{3,})[ \t]*$/;

/**
 * Fenced code blocks, also inside quotes and list items. A fence that sits inside a quote closes
 * only on a fence at the same quote depth; a top-level fence closes only on a fence indented by
 * at most three spaces. A fence that never closes runs to the end of the text.
 */
function fenceRanges(text: string, lines: Line[]): Range[] {
  const ranges: Range[] = [];
  let unterminated = false;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as Line;
    const open = FENCE_OPEN.exec(line.text);
    if (!open) {
      i++;
      continue;
    }
    const prefix = open[1] ?? "";
    const run = open[2] ?? "```";
    const info = open[3] ?? "";
    if (run.startsWith("`") && info.includes("`")) {
      // A triple backtick span on one line, not a fence. Remove the line and go on.
      ranges.push({ start: line.start, end: Math.min(line.next, text.length), kind: "codeBlocks" });
      unterminated = false;
      i++;
      continue;
    }
    const depth = countQuotes(prefix);
    const nested = depth > 0 || /[-*+\d]/.test(prefix);
    let last = lines.length - 1;
    unterminated = true;
    for (let k = i + 1; k < lines.length; k++) {
      const close = FENCE_CLOSE.exec((lines[k] as Line).text);
      if (!close) continue;
      const fence = close[3] ?? "";
      if (fence[0] !== run[0] || fence.length < run.length) continue;
      if (countQuotes(close[1] ?? "") !== depth) continue;
      if (!nested && !/^ {0,3}$/.test(close[2] ?? "")) continue;
      last = k;
      unterminated = false;
      break;
    }
    ranges.push({
      start: line.start,
      end: Math.min((lines[last] as Line).next, text.length),
      kind: "codeBlocks",
    });
    i = last + 1;
  }
  return failClosed(ranges, unterminated, text.length);
}

function endOfLine(text: string, from: number): number {
  const nl = text.indexOf("\n", from);
  return nl < 0 ? text.length : nl;
}

/** Inline Dataview and DataviewJS, and Templater tags. Unterminated ones run to the line end. */
function dynamicRanges(text: string): Range[] {
  const ranges: Range[] = [];
  const inline = /`+\$?=/g;
  for (let m = inline.exec(text); m; m = inline.exec(text)) {
    const run = /^`+/.exec(m[0])?.[0] ?? "`";
    const eol = endOfLine(text, m.index);
    const stop = text.indexOf(run, m.index + m[0].length);
    const end = stop >= 0 && stop < eol ? stop + run.length : eol;
    ranges.push({ start: m.index, end, kind: "dynamic" });
    inline.lastIndex = end;
  }
  let from = 0;
  for (;;) {
    const start = text.indexOf("<%", from);
    if (start < 0) break;
    const stop = text.indexOf("%>", start + 2);
    const end = stop >= 0 ? stop + 2 : endOfLine(text, start);
    ranges.push({ start, end, kind: "dynamic" });
    from = end;
  }
  return ranges;
}

function merge(ranges: readonly Range[]): { start: number; end: number }[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: { start: number; end: number }[] = [];
  for (const r of sorted) {
    const tail = merged[merged.length - 1];
    if (tail && r.start <= tail.end) tail.end = Math.max(tail.end, r.end);
    else merged.push({ start: r.start, end: r.end });
  }
  return merged;
}

function covered(range: Range, by: readonly { start: number; end: number }[]): boolean {
  return by.some((c) => c.start <= range.start && c.end >= range.end);
}

/** Every removal range the passes find on one text, and their counts. */
function findRanges(text: string): { all: Range[]; counts: StripCounts } {
  const lines = splitLines(text);
  const byKind: Record<Kind, Range[]> = {
    callouts: calloutRanges(text, lines),
    comments: delimitedRanges(text, "%%", "%%", "comments", true),
    htmlComments: delimitedRanges(text, "<!--", "-->", "htmlComments", false),
    codeBlocks: fenceRanges(text, lines),
    dynamic: dynamicRanges(text),
  };
  const counts = emptyCounts();
  const seen: Range[] = [];
  for (const kind of KINDS) {
    const earlier = merge(seen);
    for (const range of byKind[kind]) {
      if (!covered(range, earlier)) counts[kind]++;
    }
    seen.push(...byKind[kind]);
  }
  return { all: seen.filter((r) => r.start < r.end), counts };
}

function remove(text: string, ranges: readonly Range[]): string {
  let out = "";
  let at = 0;
  for (const r of merge(ranges)) {
    out += text.slice(at, r.start);
    at = r.end;
  }
  return out + text.slice(at);
}

/**
 * Remove everything a player must not see from a note body: `bts-` callouts, Obsidian and HTML
 * comments, fenced code, inline Dataview and Templater. Pure and never throws.
 *
 * The design spec runs the passes in a fixed order. This applies them side by side on the same
 * text and removes the union, then repeats on what is left until nothing more is found. Anything
 * one pass would remove stays removed even when an earlier pass would have taken one of its
 * markers away (a comment that opens inside a callout, a fence that opens inside a comment). On
 * well-formed notes the result equals the sequential one; on malformed notes it removes more.
 */
export function sanitizeBody(input: string): { text: string; counts: StripCounts } {
  let text = (input.startsWith("\uFEFF") ? input.slice(1) : input)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  const counts = emptyCounts();
  for (;;) {
    const found = findRanges(text);
    if (found.all.length === 0) break;
    for (const kind of KINDS) counts[kind] += found.counts[kind];
    text = remove(text, found.all);
  }
  return { text, counts };
}
