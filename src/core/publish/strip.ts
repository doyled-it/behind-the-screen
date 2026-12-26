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
  /** Indented code keeps its `%%` literal. `strict`: a line indented by four spaces or a tab that
   * follows a blank line or the start of the note, and the indented or blank lines after it.
   * `loose`: any such indented line (list continuation makes the strict rule ambiguous). */
  indent: "off" | "strict" | "loose";
  /** Math keeps its `%%` literal. `para`: `$...$` and `$$...$$` must close in the same paragraph.
   * `any`: `$$...$$` may close anywhere, `$...$` still needs the same paragraph. `pandoc`: as
   * `para`, and a single `$` opens only before a non-space and closes only after a non-space and
   * before a non-digit. */
  math: "off" | "para" | "any" | "pandoc";
}

const CODE_MODES: Reading["code"][] = ["none", "sequential", "first"];
const ESCAPE_MODES: Reading["escapes"][] = ["off", "simple", "parity"];
const INDENT_MODES: Reading["indent"][] = ["off", "strict", "loose"];
const MATH_MODES: Reading["math"][] = ["off", "para", "any", "pandoc"];
const BOOLS = [false, true];

/** Every combination of the switches. */
const READINGS: readonly Reading[] = CODE_MODES.flatMap((code) =>
  ESCAPE_MODES.flatMap((escapes) =>
    BOOLS.flatMap((html) =>
      BOOLS.flatMap((templater) =>
        BOOLS.flatMap((callout) =>
          (["left", "right"] as const).flatMap((odd) =>
            INDENT_MODES.flatMap((indent) =>
              MATH_MODES.map((math) => ({
                code,
                escapes,
                html,
                templater,
                callout,
                odd,
                indent,
                math,
              })),
            ),
          ),
        ),
      ),
    ),
  ),
);

/**
 * The readings that can differ on this text. A switch the text cannot use (no backslash before a
 * `%` or `$`, no `<!--`, no callout opener, no code marks, no run of three `%`, no indented line,
 * no dollar sign) only repeats a reading, so it is held at one value.
 */
function relevantReadings(prep: Prepared): Reading[] {
  const { text } = prep;
  const uses = {
    code: text.includes("`") || text.includes("~~~"),
    escapes: text.includes("\\%") || text.includes("\\$"),
    html: text.includes("<!--"),
    templater: text.includes("<%"),
    callout: prep.calloutOpen.some(Boolean),
    odd: text.includes("%%%"),
    indent: prep.indentedLines,
    math: prep.dollars.length > 0,
  };
  return READINGS.filter(
    (r) =>
      (uses.code || r.code === "none") &&
      (uses.escapes || r.escapes === "off") &&
      (uses.html || !r.html) &&
      (uses.templater || !r.templater) &&
      (uses.callout || !r.callout) &&
      (uses.odd || r.odd === "left") &&
      (uses.indent || r.indent === "off") &&
      (uses.math || r.math === "off"),
  );
}

/** What every reading needs about the text, worked out once. */
interface Prepared {
  text: string;
  lines: Line[];
  /** Line start offset to line index, for the lines some reading acts on. */
  special: Map<number, number>;
  fenceOpen: (RegExpExecArray | null)[];
  calloutOpen: boolean[];
  /** Whether any line starts with four spaces or a tab and has text. */
  indentedLines: boolean;
  /** Line start to the end of the indented code block that starts there (strict rule). */
  indentStrict: Map<number, number>;
  /** Line start to the end of that line, for each indented line (loose rule). */
  indentLoose: Map<number, number>;
  /** Offsets of every `$`, and of every `$` followed by `$`. */
  dollars: number[];
  pairs: number[];
  /** `mathEnd` results by offset, one table per escape mode and pairing rule. */
  mathEnds: Map<number, number>[];
  /** The `$` and `$$` lists left after dropping escaped ones, by escape mode (built on demand). */
  closers: Map<string, number[]>;
  /** `fenceClose` results by line index. */
  fenceCloses: Map<number, { last: number; unterminated: boolean }>;
  /** Offsets where some reading may act, in order, and what kind of thing starts there. */
  events: number[];
  eventKinds: number[];
  /** The events a reading with a given set of kinds needs, built once per set. */
  byMask: Map<number, { at: number[]; kinds: number[] }>;
  /** Code of the whole text with nothing shadowing anything, for the `first` reading. */
  codeFirst?: { start: number; end: number }[];
}

/** What can start at an event offset. A reading only walks the kinds it acts on. */
const EV_PCT = 1;
const EV_FENCE = 2;
const EV_CALLOUT = 4;
const EV_INDENT = 8;
const EV_TICK = 16;
const EV_HTML = 32;
const EV_TPL = 64;
const EV_DOLLAR = 128;

function eventMask(r: Reading): number {
  return (
    EV_PCT |
    (r.code === "sequential" ? EV_FENCE : 0) |
    (r.callout ? EV_CALLOUT : 0) |
    (r.indent !== "off" ? EV_INDENT : 0) |
    (r.code !== "none" ? EV_TICK : 0) |
    (r.html ? EV_HTML : 0) |
    (r.templater ? EV_TPL : 0) |
    (r.math !== "off" ? EV_DOLLAR : 0)
  );
}

function eventsFor(prep: Prepared, mask: number): { at: number[]; kinds: number[] } {
  const cached = prep.byMask.get(mask);
  if (cached) return cached;
  const at: number[] = [];
  const kinds: number[] = [];
  prep.events.forEach((pos, k) => {
    const kind = (prep.eventKinds[k] as number) & mask;
    if (kind !== 0) {
      at.push(pos);
      kinds.push(kind);
    }
  });
  const built = { at, kinds };
  prep.byMask.set(mask, built);
  return built;
}

function isIndentedLine(line: string): boolean {
  return (line.startsWith("    ") || line.startsWith("\t")) && line.trim() !== "";
}

function prepare(text: string, lines: Line[]): Prepared {
  const fenceOpen = lines.map((l) => {
    const m = FENCE_OPEN.exec(l.text);
    return m && !((m[2] ?? "").startsWith("`") && (m[3] ?? "").includes("`")) ? m : null;
  });
  const calloutOpen = lines.map((l) => CALLOUT_OPEN.test(l.text));
  const indented = lines.map((l) => isIndentedLine(l.text));
  const indentStrict = new Map<number, number>();
  const indentLoose = new Map<number, number>();
  const special = new Map<number, number>();
  lines.forEach((l, idx) => {
    if (indented[idx]) indentLoose.set(l.start, Math.min(l.next, text.length));
    if (fenceOpen[idx] || calloutOpen[idx] || indented[idx]) special.set(l.start, idx);
  });
  const indentedLines = indentLoose.size > 0;
  for (let i = 0; i < lines.length; i++) {
    const startsBlock = indented[i] && (i === 0 || (lines[i - 1] as Line).text.trim() === "");
    if (!startsBlock) continue;
    let last = i;
    for (let k = i + 1; k < lines.length; k++) {
      if (indented[k]) last = k;
      else if ((lines[k] as Line).text.trim() !== "") break;
    }
    indentStrict.set((lines[i] as Line).start, Math.min((lines[last] as Line).next, text.length));
    i = last;
  }
  const dollars: number[] = [];
  const pairs: number[] = [];
  const events: number[] = [];
  const eventKinds: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    let kind = 0;
    if (i === 0 || text.charCodeAt(i - 1) === 10) {
      const li = special.get(i);
      if (li !== undefined) {
        if (fenceOpen[li]) kind |= EV_FENCE;
        if (calloutOpen[li]) kind |= EV_CALLOUT;
        if (indented[li]) kind |= EV_INDENT;
      }
    }
    if (c === 36) {
      dollars.push(i);
      if (text.charCodeAt(i + 1) === 36) pairs.push(i);
      kind |= EV_DOLLAR;
    } else if (c === 37) {
      if (text.charCodeAt(i + 1) === 37) kind |= EV_PCT;
    } else if (c === 96) {
      if (i === 0 || text.charCodeAt(i - 1) !== 96) kind |= EV_TICK;
    } else if (c === 60) {
      if (text.startsWith("<!--", i)) kind |= EV_HTML;
      if (text.startsWith("<%", i)) kind |= EV_TPL;
    }
    if (kind !== 0) {
      events.push(i);
      eventKinds.push(kind);
    }
  }
  return {
    text,
    lines,
    special,
    fenceOpen,
    calloutOpen,
    indentedLines,
    indentStrict,
    indentLoose,
    dollars,
    pairs,
    events,
    eventKinds,
    byMask: new Map(),
    mathEnds: Array.from({ length: 12 }, () => new Map<number, number>()),
    closers: new Map(),
    fenceCloses: new Map(),
  };
}

/** Backtick runs of the text: where each starts and how long it is, plus a lookup by length. */
interface Runs {
  starts: number[];
  lengths: number[];
  byLength: Map<number, number[]>;
  /** Run start offset to run index. */
  at: Map<number, number>;
  /** `spanEnd` result per run, once known (every reading asks the same question). */
  ends: Map<number, number>;
}

function backtickRuns(text: string): Runs {
  const runs: Runs = {
    starts: [],
    lengths: [],
    byLength: new Map(),
    at: new Map(),
    ends: new Map(),
  };
  const re = /`+/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    runs.at.set(m.index, runs.starts.length);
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
  const known = runs.ends.get(k);
  if (known !== undefined) return known;
  const end = spanEndAt(runs, breaks, k);
  runs.ends.set(k, end);
  return end;
}

function spanEndAt(runs: Runs, breaks: number[], k: number): number {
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
 * The end of the math span that opens with the `$` at `at`, or -1. `$$` closes on the next `$$`;
 * a single `$` closes on the next `$`. Unless `any`, a paragraph break ends the hope of a close
 * (a single `$` always needs the same paragraph). `pandoc` also applies the spacing and digit rule.
 */
function mathEnd(
  prep: Prepared,
  breaks: number[],
  at: number,
  math: Reading["math"],
  escapes: Reading["escapes"],
): number {
  const table = prep.mathEnds[
    ESCAPE_MODES.indexOf(escapes) * 3 + (math === "any" ? 1 : math === "pandoc" ? 2 : 0)
  ] as Map<number, number>;
  const known = table.get(at);
  if (known !== undefined) return known;
  const end = mathEndAt(prep, breaks, at, math, escapes);
  table.set(at, end);
  return end;
}

/** Whether the character at `at` follows a backslash that escapes it, under an escape mode. */
function isEscaped(text: string, at: number, escapes: Reading["escapes"]): boolean {
  if (escapes === "off") return false;
  if (escapes === "simple") return at > 0 && text[at - 1] === "\\";
  let n = 0;
  while (at - 1 - n >= 0 && text[at - 1 - n] === "\\") n++;
  return n % 2 === 1;
}

/** The `$` (or `$$`) offsets that can close a span: an escaped `$` stays literal unless escapes are off. */
function closersFor(
  prep: Prepared,
  block: boolean,
  escapes: Reading["escapes"],
  pandoc = false,
): number[] {
  const raw = block ? prep.pairs : prep.dollars;
  if (escapes === "off" && !pandoc) return raw;
  const key = `${block ? "b" : "i"}${escapes}${pandoc ? "p" : ""}`;
  let list = prep.closers.get(key);
  if (!list) {
    list = raw.filter(
      (i) =>
        !isEscaped(prep.text, i, escapes) &&
        (!pandoc || (!isSpace(prep.text[i - 1]) && !isDigit(prep.text[i + 1]))),
    );
    prep.closers.set(key, list);
  }
  return list;
}

function isSpace(ch: string | undefined): boolean {
  return ch === undefined || /\s/.test(ch);
}

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= "0" && ch <= "9";
}

function mathEndAt(
  prep: Prepared,
  breaks: number[],
  at: number,
  math: Reading["math"],
  escapes: Reading["escapes"],
): number {
  const anywhere = math === "any";
  const block = prep.text.charCodeAt(at + 1) === 36;
  const pandoc = math === "pandoc" && !block;
  if (pandoc && isSpace(prep.text[at + 1])) return -1;
  const list = closersFor(prep, block, escapes, pandoc);
  const close = list[firstAbove(list, block ? at + 1 : at)];
  if (close === undefined) return -1;
  if (!(block && anywhere)) {
    const b = breaks[firstAbove(breaks, at - 1)];
    if (b !== undefined && b < close) return -1;
  }
  return close + (block ? 2 : 1);
}

/**
 * One reading of the `%%` pairs. The comment ranges go into `marks` as start and end pairs. It
 * returns the fences the reading saw (a comment can swallow a fence opener or closer, so these
 * can differ from the plain pass).
 */
function readComments(
  prep: Prepared,
  runs: Runs,
  breaks: number[],
  reading: Reading,
  marks: number[],
  delims?: number[],
): Range[] {
  const { text, lines } = prep;
  const { at: events, kinds } = eventsFor(prep, eventMask(reading));
  const fences: Range[] = [];
  marks.length = 0;
  const code = reading.code === "first" ? firstCode(prep, runs, breaks) : [];
  const indentAt =
    reading.indent === "strict"
      ? prep.indentStrict
      : reading.indent === "loose"
        ? prep.indentLoose
        : null;
  let c = 0;
  let open = -1;
  let calloutUntil = -1;
  let runEnd = 0;
  let cur = 0;
  const escaped = (at: number): boolean => {
    if (reading.escapes === "off") return false;
    if (reading.escapes === "simple") return at > 0 && text[at - 1] === "\\";
    let n = 0;
    while (at - 1 - n >= 0 && text[at - 1 - n] === "\\") n++;
    return n % 2 === 1;
  };
  for (let p = 0; p < events.length; p++) {
    const i = events[p] as number;
    if (i < cur) continue;
    if (reading.code === "first") {
      while (c < code.length && (code[c] as { end: number }).end <= i) c++;
      const hit = code[c];
      if (hit && hit.start <= i) {
        cur = hit.end;
        continue;
      }
    }
    const li =
      (kinds[p] as number) & (EV_FENCE | EV_CALLOUT | EV_INDENT) ? prep.special.get(i) : undefined;
    if (li !== undefined && open < 0) {
      if (reading.callout && prep.calloutOpen[li]) calloutUntil = endOfLine(text, i);
      const shielded = indentAt?.get(i);
      if (shielded !== undefined) {
        cur = shielded;
        continue;
      }
      const m = reading.code === "sequential" ? prep.fenceOpen[li] : null;
      if (m) {
        let found = prep.fenceCloses.get(li);
        if (!found) {
          found = fenceClose(lines, li, m[1] ?? "", m[2] ?? "```");
          prep.fenceCloses.set(li, found);
        }
        const end = Math.min((lines[found.last] as Line).next, text.length);
        fences.push({ start: i, end, kind: "codeBlocks" });
        cur = end;
        continue;
      }
    }
    const kind = kinds[p] as number;
    if (kind & EV_PCT) {
      if (reading.odd === "right" && text.charCodeAt(i + 2) === 37) {
        if (i >= runEnd) {
          runEnd = i;
          while (text[runEnd] === "%") runEnd++;
        }
        if ((runEnd - i) % 2 === 1) {
          cur = i + 1;
          continue;
        }
      }
      if (i >= calloutUntil && !escaped(i)) {
        delims?.push(i);
        if (open < 0) open = i;
        else {
          marks.push(open, i + 2);
          open = -1;
        }
        cur = i + 2;
        continue;
      }
      continue;
    }
    if (open < 0) {
      if (kind & EV_HTML) {
        const stop = text.indexOf("-->", i + 4);
        cur = stop < 0 ? text.length : stop + 3;
        continue;
      }
      if (kind & EV_TPL) {
        const stop = text.indexOf("%>", i + 2);
        cur = stop >= 0 ? stop + 2 : endOfLine(text, i);
        continue;
      }
      if (reading.code === "sequential" && kind & EV_TICK) {
        const k = runs.at.get(i);
        if (k !== undefined) {
          const end = spanEnd(runs, breaks, k);
          cur = end < 0 ? i + (runs.lengths[k] as number) : end;
          continue;
        }
      }
      if (kind & EV_DOLLAR && !escaped(i)) {
        const end = mathEnd(prep, breaks, i, reading.math, reading.escapes);
        if (end >= 0) {
          cur = end;
          continue;
        }
      }
    }
  }
  if (open >= 0) {
    // Unbalanced markers: fail closed from the first one (see failClosed).
    const first = marks.length >= 2 ? (marks[0] as number) : open;
    marks.length = 0;
    marks.push(first, text.length);
  }
  return fences;
}

/**
 * Contexts the readings do not model, in a text that has `%%`: a backslash directly before a
 * backtick, `<`, `$` or `%` (whether it escapes is ambiguous), and an inline code span that runs
 * across a line that opens a fence (a fence opener interrupts a paragraph, so that span may not
 * exist). Such a text is unclean, and the sanitiser treats it as an unterminated comment.
 */
function ambiguousContext(prep: Prepared, runs: Runs, breaks: number[]): boolean {
  const { text } = prep;
  if (/\\[`<$%]/.test(text)) return true;
  const fenceStarts: number[] = [];
  prep.lines.forEach((l, idx) => {
    if (prep.fenceOpen[idx]) fenceStarts.push(l.start);
  });
  if (fenceStarts.length === 0) return false;
  for (let k = 0; k < runs.starts.length; k++) {
    const start = runs.starts[k] as number;
    if (prep.fenceOpen[prep.special.get(lineStartOf(text, start)) ?? -1]) continue;
    const end = spanEnd(runs, breaks, k);
    if (end < 0) continue;
    const next = fenceStarts[firstAbove(fenceStarts, start)];
    if (next !== undefined && next < end) return true;
  }
  return false;
}

function lineStartOf(text: string, at: number): number {
  return text.lastIndexOf("\n", at - 1) + 1;
}

/**
 * Whether the `%%` markers of a body are unambiguous: there are none, or every one of them is a
 * delimiter under every reading the sanitiser tries, the readings agree on which they are, and
 * they pair into closed pairs. A `%%` that any reading shields (code, math, an HTML comment, a
 * Templater tag, a callout opener, a backslash, a run of three or more `%`) or leaves unpaired
 * makes the body unclean. Each reading is one linear pass; the check stops at the first mismatch.
 */
export function commentMarkersClean(input: string): boolean {
  if (!input.includes("%%")) return true;
  const text = input
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  if (text.includes("%%%")) return false;
  const all: number[] = [];
  for (let at = text.indexOf("%%"); at >= 0; at = text.indexOf("%%", at + 2)) all.push(at);
  if (all.length % 2 === 1) return false;
  const prep = prepare(text, splitLines(text));
  const runs = backtickRuns(text);
  const breaks = paragraphBreaks(text);
  if (ambiguousContext(prep, runs, breaks)) return false;
  const marks: number[] = [];
  const delims: number[] = [];
  for (const reading of relevantReadings(prep)) {
    delims.length = 0;
    readComments(prep, runs, breaks, reading, marks, delims);
    if (delims.length !== all.length) return false;
  }
  return true;
}

/** Fences and inline spans over the whole text, found before any `%%` is paired. */
function firstCode(prep: Prepared, runs: Runs, breaks: number[]): { start: number; end: number }[] {
  if (prep.codeFirst) return prep.codeFirst;
  const { text, lines } = prep;
  const found: { start: number; end: number }[] = [];
  let cur = 0;
  for (const i of prep.events) {
    if (i < cur) continue;
    const li = prep.special.get(i);
    const m = li === undefined ? null : prep.fenceOpen[li];
    if (li !== undefined && m) {
      const close = fenceClose(lines, li, m[1] ?? "", m[2] ?? "```");
      const end = Math.min((lines[close.last] as Line).next, text.length);
      found.push({ start: i, end });
      cur = end;
      continue;
    }
    const k = text[i] === "`" ? runs.at.get(i) : undefined;
    if (k !== undefined) {
      const end = spanEnd(runs, breaks, k);
      if (end >= 0) found.push({ start: i, end });
      cur = end < 0 ? i + (runs.lengths[k] as number) : end;
    }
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

/** Whether one of the merged (sorted, disjoint) ranges holds `range` whole. */
function covered(range: Range, by: readonly { start: number; end: number }[]): boolean {
  let lo = 0;
  let hi = by.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((by[mid] as { start: number }).start <= range.start) lo = mid + 1;
    else hi = mid;
  }
  const holder = by[lo - 1];
  return holder !== undefined && holder.end >= range.end;
}

/**
 * The `%%` comments under every reading (see `Reading`) and the fences those readings saw,
 * merged. A note removes at least what any one reading removes. Each reading is one linear pass.
 * Ranges go into a difference array as each reading ends, so no list of every reading's ranges
 * is ever held.
 */
function commentAndFenceRanges(
  text: string,
  lines: Line[],
): { comments: Range[]; fences: Range[] } {
  const prep = prepare(text, lines);
  const runs = backtickRuns(text);
  const breaks = paragraphBreaks(text);
  const diff = new Int32Array(text.length + 1);
  const plain = delimitedRanges(text, "%%", "%%", "comments", true);
  for (const r of plain) {
    diff[r.start] = (diff[r.start] as number) + 1;
    diff[r.end] = (diff[r.end] as number) - 1;
  }
  const fences = fenceRanges(text, lines);
  const first = text.indexOf("%%");
  if (first >= 0 && ambiguousContext(prep, runs, breaks)) {
    diff[first] = (diff[first] as number) + 1;
    diff[text.length] = (diff[text.length] as number) - 1;
  }
  const stride = text.length + 1;
  const known = new Set<number>();
  for (const r of fences) known.add(r.start * stride + r.end);
  const marks: number[] = [];
  for (const reading of relevantReadings(prep)) {
    for (const r of readComments(prep, runs, breaks, reading, marks)) {
      const key = r.start * stride + r.end;
      if (!known.has(key)) {
        known.add(key);
        fences.push(r);
      }
    }
    for (let k = 0; k < marks.length; k += 2) {
      const a = marks[k] as number;
      const b = marks[k + 1] as number;
      diff[a] = (diff[a] as number) + 1;
      diff[b] = (diff[b] as number) - 1;
    }
  }
  const comments: Range[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at <= text.length; at++) {
    const before = depth;
    depth += diff[at] as number;
    if (before <= 0 && depth > 0) from = at;
    else if (before > 0 && depth <= 0) comments.push({ start: from, end: at, kind: "comments" });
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
    // A loop, not push(...list): a spread of a long list overflows the call stack.
    for (const range of byKind[kind]) seen.push(range);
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
