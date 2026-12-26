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

/** How a reader decides which `%%` pair up. Every combination is tried and the results merged. */
interface Reading {
  /** `none`: position only. `sequential`: code is recognised left to right and a comment swallows
   * what it covers. `first`: code is resolved over the whole text, then `%%` pair outside it. */
  code: "none" | "sequential" | "first";
  /** `off`: a backslash means nothing. `simple`: a `%%` right after a backslash is literal.
   * `parity`: a `%%` after an odd number of backslashes is literal. */
  escapes: "off" | "simple" | "parity";
  /** A `<!-- -->` region keeps its `%%` literal. */
  html: boolean;
  /** A `<% %>` tag keeps its `%%` literal. */
  templater: boolean;
  /** The `%%` on a `[!bts-` callout opener line are literal. */
  callout: boolean;
  /** An odd run of three or more `%` reads as `%%` pairs after a lone `%` (`right`) or before it. */
  odd: "left" | "right";
}

const CODE_MODES: Reading["code"][] = ["none", "sequential", "first"];
const ESCAPE_MODES: Reading["escapes"][] = ["off", "simple", "parity"];
const BOOLS = [false, true];

/** Every combination of the switches. */
const READINGS: readonly Reading[] = CODE_MODES.flatMap((code) =>
  ESCAPE_MODES.flatMap((escapes) =>
    BOOLS.flatMap((html) =>
      BOOLS.flatMap((templater) =>
        BOOLS.flatMap((callout) =>
          (["left", "right"] as const).map((odd) => ({
            code,
            escapes,
            html,
            templater,
            callout,
            odd,
          })),
        ),
      ),
    ),
  ),
);

/**
 * The readings that can differ on this text. A switch the text cannot use (no backslash, no
 * `<!--`, no callout opener, no code marks, no run of three `%`) only repeats a reading, so it
 * is held at one value.
 */
function relevantReadings(prep: Prepared): Reading[] {
  const { text } = prep;
  const uses = {
    code: text.includes("`") || text.includes("~~~"),
    escapes: text.includes("\\"),
    html: text.includes("<!--"),
    templater: text.includes("<%"),
    callout: prep.calloutOpen.some(Boolean),
    odd: text.includes("%%%"),
  };
  return READINGS.filter(
    (r) =>
      (uses.code || r.code === "none") &&
      (uses.escapes || r.escapes === "off") &&
      (uses.html || !r.html) &&
      (uses.templater || !r.templater) &&
      (uses.callout || !r.callout) &&
      (uses.odd || r.odd === "left"),
  );
}

/** What every reading needs about the text, worked out once. */
interface Prepared {
  text: string;
  lines: Line[];
  lineAt: Map<number, number>;
  fenceOpen: (RegExpExecArray | null)[];
  calloutOpen: boolean[];
  /** Code of the whole text with nothing shadowing anything, for the `first` reading. */
  codeFirst?: { start: number; end: number }[];
}

function prepare(text: string, lines: Line[]): Prepared {
  return {
    text,
    lines,
    lineAt: new Map(lines.map((l, idx) => [l.start, idx])),
    fenceOpen: lines.map((l) => {
      const m = FENCE_OPEN.exec(l.text);
      return m && !((m[2] ?? "").startsWith("`") && (m[3] ?? "").includes("`")) ? m : null;
    }),
    calloutOpen: lines.map((l) => CALLOUT_OPEN.test(l.text)),
  };
}

/** Backtick runs of the text: where each starts and how long it is, plus a lookup by length. */
interface Runs {
  starts: number[];
  lengths: number[];
  byLength: Map<number, number[]>;
}

function backtickRuns(text: string): Runs {
  const runs: Runs = { starts: [], lengths: [], byLength: new Map() };
  const re = /`+/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    runs.starts.push(m.index);
    runs.lengths.push(m[0].length);
    const list = runs.byLength.get(m[0].length) ?? [];
    list.push(runs.starts.length - 1);
    runs.byLength.set(m[0].length, list);
  }
  return runs;
}

/** The first index of `list` whose value is above `value` (a binary search). */
function firstAbove(list: number[], value: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((list[mid] as number) > value) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Where blank lines (a paragraph break) fall, to bound an inline span. */
function paragraphBreaks(text: string): number[] {
  const at: number[] = [];
  const re = /\n[ \t]*\n/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    at.push(m.index);
    re.lastIndex = m.index + 1;
  }
  return at;
}

/**
 * The end of the inline span whose opening run `k` is `n` long, or -1: the next run of exactly
 * `n` backticks, when no paragraph break lies between them.
 */
function spanEnd(runs: Runs, breaks: number[], k: number): number {
  const n = runs.lengths[k] as number;
  const from = (runs.starts[k] as number) + n;
  const same = runs.byLength.get(n) ?? [];
  const next = same[firstAbove(same, k)];
  if (next === undefined) return -1;
  const closeAt = runs.starts[next] as number;
  const b = breaks[firstAbove(breaks, from - 2)];
  if (b !== undefined && b < closeAt) return -1;
  return closeAt + n;
}

/**
 * One reading of the `%%` pairs. It returns the comment ranges, and the fences the reading saw
 * (a comment can swallow a fence opener or closer, so these can differ from the plain pass).
 */
function readComments(
  prep: Prepared,
  runs: Runs,
  breaks: number[],
  reading: Reading,
): { comments: Range[]; fences: Range[] } {
  const { text, lines } = prep;
  const comments: Range[] = [];
  const fences: Range[] = [];
  const runAt = new Map<number, number>();
  if (reading.code !== "none") runs.starts.forEach((s, k) => runAt.set(s, k));
  const code = reading.code === "first" ? firstCode(prep, runs, breaks, runAt) : [];
  let c = 0;
  let open = -1;
  let calloutUntil = -1;
  let runEnd = 0;
  let i = 0;
  const escaped = (at: number): boolean => {
    if (reading.escapes === "off") return false;
    if (reading.escapes === "simple") return at > 0 && text[at - 1] === "\\";
    let n = 0;
    while (at - 1 - n >= 0 && text[at - 1 - n] === "\\") n++;
    return n % 2 === 1;
  };
  while (i < text.length) {
    if (reading.code === "first") {
      while (c < code.length && (code[c] as { end: number }).end <= i) c++;
      const hit = code[c];
      if (hit && hit.start <= i) {
        i = hit.end;
        continue;
      }
    }
    const li = prep.lineAt.get(i);
    if (li !== undefined && open < 0) {
      if (reading.callout && prep.calloutOpen[li]) calloutUntil = endOfLine(text, i);
      const m = reading.code === "sequential" ? prep.fenceOpen[li] : null;
      if (m) {
        const found = fenceClose(lines, li, m[1] ?? "", m[2] ?? "```");
        const end = Math.min((lines[found.last] as Line).next, text.length);
        fences.push({ start: i, end, kind: "codeBlocks" });
        i = end;
        continue;
      }
    }
    if (reading.odd === "right" && text.startsWith("%%%", i)) {
      if (i >= runEnd) {
        runEnd = i;
        while (text[runEnd] === "%") runEnd++;
      }
      if ((runEnd - i) % 2 === 1) {
        i++;
        continue;
      }
    }
    if (text.startsWith("%%", i) && i >= calloutUntil && !escaped(i)) {
      if (open < 0) open = i;
      else {
        comments.push({ start: open, end: i + 2, kind: "comments" });
        open = -1;
      }
      i += 2;
      continue;
    }
    if (open < 0) {
      if (reading.html && text.startsWith("<!--", i)) {
        const stop = text.indexOf("-->", i + 4);
        i = stop < 0 ? text.length : stop + 3;
        continue;
      }
      if (reading.templater && text.startsWith("<%", i)) {
        const stop = text.indexOf("%>", i + 2);
        i = stop >= 0 ? stop + 2 : endOfLine(text, i);
        continue;
      }
      if (reading.code === "sequential" && text[i] === "`") {
        const k = runAt.get(i);
        if (k !== undefined) {
          const end = spanEnd(runs, breaks, k);
          i = end < 0 ? i + (runs.lengths[k] as number) : end;
          continue;
        }
      }
    }
    i++;
  }
  if (open >= 0) comments.push({ start: open, end: text.length, kind: "comments" });
  return { comments: failClosed(comments, open >= 0, text.length), fences };
}

/** Fences and inline spans over the whole text, found before any `%%` is paired. */
function firstCode(
  prep: Prepared,
  runs: Runs,
  breaks: number[],
  runAt: Map<number, number>,
): { start: number; end: number }[] {
  if (prep.codeFirst) return prep.codeFirst;
  const { text, lines } = prep;
  const found: { start: number; end: number }[] = [];
  let i = 0;
  while (i < text.length) {
    const li = prep.lineAt.get(i);
    const m = li === undefined ? null : prep.fenceOpen[li];
    if (li !== undefined && m) {
      const close = fenceClose(lines, li, m[1] ?? "", m[2] ?? "```");
      const end = Math.min((lines[close.last] as Line).next, text.length);
      found.push({ start: i, end });
      i = end;
      continue;
    }
    const k = text[i] === "`" ? runAt.get(i) : undefined;
    if (k !== undefined) {
      const end = spanEnd(runs, breaks, k);
      if (end >= 0) found.push({ start: i, end });
      i = end < 0 ? i + (runs.lengths[k] as number) : end;
      continue;
    }
    i++;
  }
  prep.codeFirst = found;
  return found;
}

function endOfLine(text: string, from: number): number {
  const nl = text.indexOf("\n", from);
  return nl < 0 ? text.length : nl;
}

/** Inline Dataview and DataviewJS, and Templater tags. Unterminated ones run to the line end. */
function dynamicRanges(text: string): Range[] {
  const ranges: Range[] = [];
  // Work run by run: a regex that may start inside a long backtick run is quadratic on it.
  const runs = /`+/g;
  for (let m = runs.exec(text); m; m = runs.exec(text)) {
    const run = m[0];
    const at = m.index + run.length;
    const mark = text.startsWith("$=", at) ? 2 : text.startsWith("=", at) ? 1 : 0;
    if (mark === 0) continue;
    const eol = endOfLine(text, m.index);
    const stop = text.indexOf(run, at + mark);
    const end = stop >= 0 && stop < eol ? stop + run.length : eol;
    ranges.push({ start: m.index, end, kind: "dynamic" });
    runs.lastIndex = end;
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
 * The `%%` comments under every reading (see `Reading`) and the fences those readings saw,
 * merged. A note removes at least what any one reading removes. Each reading is one linear pass.
 */
function commentAndFenceRanges(
  text: string,
  lines: Line[],
): { comments: Range[]; fences: Range[] } {
  const prep = prepare(text, lines);
  const runs = backtickRuns(text);
  const breaks = paragraphBreaks(text);
  const all: Range[] = delimitedRanges(text, "%%", "%%", "comments", true);
  const fences = fenceRanges(text, lines);
  const known = new Set(fences.map((r) => `${r.start}:${r.end}`));
  for (const reading of relevantReadings(prep)) {
    const read = readComments(prep, runs, breaks, reading);
    all.push(...read.comments);
    for (const r of read.fences) {
      const key = `${r.start}:${r.end}`;
      if (!known.has(key)) {
        known.add(key);
        fences.push(r);
      }
    }
  }
  const comments = merge(all).map((r) => ({ ...r, kind: "comments" as const }));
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
