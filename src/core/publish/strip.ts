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

/** Where the fence that opens on line `i` ends: the closing line, or the last line. */
function fenceClose(
  lines: Line[],
  i: number,
  prefix: string,
  run: string,
): { last: number; unterminated: boolean } {
  const depth = countQuotes(prefix);
  const nested = depth > 0 || /[-*+\d]/.test(prefix);
  for (let k = i + 1; k < lines.length; k++) {
    const close = FENCE_CLOSE.exec((lines[k] as Line).text);
    if (!close) continue;
    const fence = close[3] ?? "";
    if (fence[0] !== run[0] || fence.length < run.length) continue;
    if (countQuotes(close[1] ?? "") !== depth) continue;
    if (!nested && !/^ {0,3}$/.test(close[2] ?? "")) continue;
    return { last: k, unterminated: false };
  }
  return { last: lines.length - 1, unterminated: true };
}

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
    const found = fenceClose(lines, i, prefix, run);
    const last = found.last;
    unterminated = found.unterminated;
    ranges.push({
      start: line.start,
      end: Math.min((lines[last] as Line).next, text.length),
      kind: "codeBlocks",
    });
    i = last + 1;
  }
  return failClosed(ranges, unterminated, text.length);
}

/**
 * Obsidian comments read the way Obsidian does: `%%` inside a fenced block or an inline code span
 * is literal, the other `%%` pair left to right, and an unterminated one runs to the end. A
 * comment hides everything up to the next `%%`, including a fence opener or a backtick. With
 * `escapes`, a `%%` after a backslash is literal too. It also returns the fences it saw, which
 * can differ from the position-only fence pass when a comment swallowed an opener or a closer.
 */
function codeAwareRanges(
  text: string,
  lines: Line[],
  escapes: boolean,
): { comments: Range[]; fences: Range[] } {
  const starts = new Map<number, number>(lines.map((l, idx) => [l.start, idx]));
  const ranges: Range[] = [];
  const fences: Range[] = [];
  let open = -1;
  let i = 0;
  while (i < text.length) {
    const li = starts.get(i);
    if (open < 0 && li !== undefined) {
      const m = FENCE_OPEN.exec((lines[li] as Line).text);
      if (m && !((m[2] ?? "").startsWith("`") && (m[3] ?? "").includes("`"))) {
        const found = fenceClose(lines, li, m[1] ?? "", m[2] ?? "```");
        const end = Math.min((lines[found.last] as Line).next, text.length);
        fences.push({ start: i, end, kind: "codeBlocks" });
        i = end;
        continue;
      }
    }
    if (text.startsWith("%%", i) && !(escapes && i > 0 && text[i - 1] === "\\")) {
      if (open < 0) {
        open = i;
      } else {
        ranges.push({ start: open, end: i + 2, kind: "comments" });
        open = -1;
      }
      i += 2;
      continue;
    }
    if (open < 0 && text[i] === "`") {
      let n = 0;
      while (text[i + n] === "`") n++;
      const spanEnd = inlineCodeEnd(text, i + n, n);
      i = spanEnd < 0 ? i + n : spanEnd;
      continue;
    }
    i++;
  }
  if (open >= 0) ranges.push({ start: open, end: text.length, kind: "comments" });
  return { comments: ranges, fences };
}

/** The offset past the backtick run of exactly `n` that closes a span, within one paragraph. */
function inlineCodeEnd(text: string, from: number, n: number): number {
  const runs = /`+/g;
  runs.lastIndex = from;
  for (let m = runs.exec(text); m; m = runs.exec(text)) {
    if (/\n[ \t]*\n/.test(text.slice(from, m.index))) return -1;
    if (m[0].length === n) return m.index + n;
  }
  return -1;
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

/**
 * The position-only pairing and two code-aware readings (with and without backslash escapes),
 * merged. A note removes at least what any one reading removes, fences included.
 */
function commentAndFenceRanges(
  text: string,
  lines: Line[],
): { comments: Range[]; fences: Range[] } {
  const plain = delimitedRanges(text, "%%", "%%", "comments", true);
  const readings = [codeAwareRanges(text, lines, false), codeAwareRanges(text, lines, true)];
  const comments = merge([...plain, ...readings.flatMap((r) => r.comments)]).map((r) => ({
    ...r,
    kind: "comments" as const,
  }));
  const fences = fenceRanges(text, lines);
  const known = new Set(fences.map((r) => `${r.start}:${r.end}`));
  for (const r of readings.flatMap((x) => x.fences)) {
    if (!known.has(`${r.start}:${r.end}`)) {
      known.add(`${r.start}:${r.end}`);
      fences.push(r);
    }
  }
  return { comments, fences };
}

/** Every removal range the passes find on one text, and their counts. */
function findRanges(text: string): { all: Range[]; counts: StripCounts } {
  const lines = splitLines(text);
  const commentsAndFences = commentAndFenceRanges(text, lines);
  const byKind: Record<Kind, Range[]> = {
    callouts: calloutRanges(text, lines),
    comments: commentsAndFences.comments,
    htmlComments: delimitedRanges(text, "<!--", "-->", "htmlComments", false),
    codeBlocks: commentsAndFences.fences,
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
