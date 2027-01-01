import { describe, expect, it } from "vitest";
import { cleanup, selfCheck } from "../../src/core/publish/links";
import { commentMarkersClean, sanitizeBody } from "../../src/core/publish/strip";

/**
 * A differential test. The oracle below is written on its own, character by character, and does
 * not import anything from strip.ts. For a note and a reading it says which characters sit hidden
 * inside a `%%` comment, a `bts-` callout or an HTML comment. The sanitiser must remove every
 * SECRET marker that is hidden under ANY reading, or the note must fail the final selfCheck (the
 * export leaves such a note out, which is safe).
 */

type Code = "none" | "sequential" | "first";
interface Reading {
  code: Code;
  /** off, a backslash before `%%` makes it literal, or only an odd run of backslashes does. */
  esc: "off" | "simple" | "parity";
  html: boolean;
  tpl: boolean;
  callout: boolean;
  /** For `%%%`: read it as `%%` then `%` (left), or `%` then `%%` (right). */
  pct3: "left" | "right";
  /** Indented code keeps its `%%` literal: off, after a blank line only, or any indented line. */
  indent: "off" | "strict" | "loose";
  /** Math keeps its `%%` literal: off, `$$` closes in the same paragraph, or `$$` closes anywhere. */
  math: "off" | "para" | "any" | "pandoc";
  /** A line that opens a fence interrupts an inline code span (CommonMark block structure first). */
  fenceBreak: boolean;
  /** A backslash before a backtick makes it literal, so it cannot open a code span. */
  escTick: boolean;
}

const lineEnd = (s: string, p: number): number => {
  const k = s.indexOf("\n", p);
  return k < 0 ? s.length : k;
};
const countGt = (s: string): number => s.split(">").length - 1;

/** A fence that opens on the line starting at `p`: the offset just past its end, or null. */
function fenceAt(s: string, p: number): number | null {
  const e = lineEnd(s, p);
  const m = /^[ >]*(`{3,}|~{3,})(.*)$/.exec(s.slice(p, e));
  if (!m) return null;
  const run = m[1] as string;
  if (run[0] === "`" && (m[2] as string).includes("`")) return null;
  const depth = countGt(s.slice(p, p + m[0].length - run.length - (m[2] as string).length));
  let q = e + 1;
  while (q <= s.length && e < s.length) {
    const e2 = lineEnd(s, q);
    const c = /^([ >]*)(`{3,}|~{3,})[ \t]*$/.exec(s.slice(q, e2));
    if (c && (c[2] as string)[0] === run[0] && (c[2] as string).length >= run.length) {
      if (countGt(c[1] as string) === depth) return Math.min(e2 + 1, s.length);
    }
    if (e2 >= s.length) break;
    q = e2 + 1;
  }
  return s.length;
}

/** Whether a line that opens a fence starts after `p` and at or before `q`. */
function fenceLineBetween(s: string, p: number, q: number): boolean {
  for (let k = s.indexOf("\n", p); k >= 0 && k < q; k = s.indexOf("\n", k + 1)) {
    if (fenceAt(s, k + 1) !== null) return true;
  }
  return false;
}

/** Whether the character at `at` follows an odd run of backslashes. */
function backslashed(s: string, at: number): boolean {
  let n = 0;
  while (at - 1 - n >= 0 && s[at - 1 - n] === "\\") n++;
  return n % 2 === 1;
}

/** The end of an inline code span that opens at the run `p`, or -1. */
function spanAt(s: string, p: number, fenceBreak = false): number {
  let r = 0;
  while (s[p + r] === "`") r++;
  let q = p + r;
  while (q < s.length) {
    if (s[q] !== "`") {
      q++;
      continue;
    }
    let l = 0;
    while (s[q + l] === "`") l++;
    if (/\n[ \t]*\n/.test(s.slice(p, q))) return -1;
    if (fenceBreak && fenceLineBetween(s, p, q)) return -1;
    if (l === r) return q + l;
    q += l;
  }
  return -1;
}

/** Code over the whole text, before any `%%` is read. */
function codeRegions(s: string, rd: Reading): [number, number][] {
  const out: [number, number][] = [];
  let i = 0;
  while (i < s.length) {
    if (i === 0 || s[i - 1] === "\n") {
      const f = fenceAt(s, i);
      if (f !== null) {
        out.push([i, f]);
        i = f;
        continue;
      }
    }
    if (s[i] === "`") {
      if (rd.escTick && backslashed(s, i)) {
        i++;
        continue;
      }
      const e = spanAt(s, i, rd.fenceBreak);
      let r = 0;
      while (s[i + r] === "`") r++;
      if (e >= 0) out.push([i, e]);
      i = e >= 0 ? e : i + r;
      continue;
    }
    i++;
  }
  return out;
}

const isBlank = (line: string): boolean => /^[ \t]*$/.test(line);
const isIndented = (line: string): boolean => /^( {4}|\t)/.test(line) && !isBlank(line);

/** Indented code regions: line start offset to the offset where the region ends. */
function indentRegions(s: string, mode: "strict" | "loose"): Map<number, number> {
  const out = new Map<number, number>();
  const starts: number[] = [];
  const texts: string[] = [];
  for (let p = 0; p <= s.length;) {
    const e = lineEnd(s, p);
    starts.push(p);
    texts.push(s.slice(p, e));
    p = e + 1;
  }
  const endOf = (k: number): number => Math.min(starts[k + 1] ?? s.length + 1, s.length + 1);
  for (let k = 0; k < texts.length; k++) {
    if (!isIndented(texts[k] as string)) continue;
    if (mode === "loose") {
      out.set(starts[k] as number, endOf(k));
      continue;
    }
    if (k > 0 && !isBlank(texts[k - 1] as string)) continue;
    let last = k;
    for (let q = k + 1; q < texts.length; q++) {
      if (isIndented(texts[q] as string)) last = q;
      else if (!isBlank(texts[q] as string)) break;
    }
    out.set(starts[k] as number, endOf(last));
    k = last;
  }
  return out;
}

/** The end of the math span opening at `i`, or -1. */
function mathAt(
  s: string,
  i: number,
  mode: "para" | "any" | "pandoc",
  esc: (at: number) => boolean,
): number {
  const block = s[i + 1] === "$";
  const pandoc = mode === "pandoc" && !block;
  if (pandoc && (i + 1 >= s.length || /\s/.test(s[i + 1] as string))) return -1;
  // Pandoc rule for a single dollar: the closer follows a non-space and precedes a non-digit.
  const bad = (j: number): boolean =>
    esc(j) ||
    (pandoc && (j === 0 || /\s/.test(s[j - 1] as string) || /[0-9]/.test(s[j + 1] ?? "")));
  let j = block ? s.indexOf("$$", i + 2) : s.indexOf("$", i + 1);
  while (j >= 0 && bad(j)) j = block ? s.indexOf("$$", j + 1) : s.indexOf("$", j + 1);
  if (j < 0) return -1;
  if (!(block && mode === "any") && /\n[ \t]*\n/.test(s.slice(i, j))) return -1;
  return j + (block ? 2 : 1);
}

/** Which characters are hidden under a reading. */
function hiddenChars(s: string, rd: Reading): boolean[] {
  const hide = new Array<boolean>(s.length).fill(false);
  const mark = (a: number, b: number): void => {
    for (let k = a; k < Math.min(b, s.length); k++) hide[k] = true;
  };
  // HTML comments, by position.
  for (let i = s.indexOf("<!--"); i >= 0;) {
    const e = s.indexOf("-->", i + 4);
    const end = e < 0 ? s.length : e + 3;
    mark(i, end);
    i = s.indexOf("<!--", end);
  }
  // Callouts: an opener line and the lines after it that start with `>`.
  for (let p = 0; p < s.length;) {
    const e = lineEnd(s, p);
    if (/^[ >]*\[!bts-/.test(s.slice(p, e))) {
      let end = e;
      while (end < s.length) {
        const e2 = lineEnd(s, end + 1);
        if (!/^ *>/.test(s.slice(end + 1, e2))) break;
        end = e2;
      }
      mark(p, end + 1);
      p = end + 1;
    } else p = e + 1;
  }
  // `%%` comments.
  const code = rd.code === "first" ? codeRegions(s, rd) : [];
  const escaped = (at: number): boolean => {
    if (rd.esc === "off") return false;
    let n = 0;
    while (at - 1 - n >= 0 && s[at - 1 - n] === "\\") n++;
    return rd.esc === "simple" ? n >= 1 : n % 2 === 1;
  };
  const regions = rd.indent === "off" ? null : indentRegions(s, rd.indent);
  let open = -1;
  let calloutEnd = -1;
  let i = 0;
  while (i < s.length) {
    const hit = code.find(([a, b]) => a <= i && i < b);
    if (hit) {
      i = hit[1];
      continue;
    }
    const atStart = i === 0 || s[i - 1] === "\n";
    if (open < 0) {
      if (atStart && rd.callout && /^[ >]*\[!bts-/.test(s.slice(i, lineEnd(s, i)))) {
        calloutEnd = lineEnd(s, i);
      }
      if (rd.code === "sequential") {
        if (atStart) {
          const f = fenceAt(s, i);
          if (f !== null) {
            i = f;
            continue;
          }
        }
        if (s[i] === "`") {
          if (rd.escTick && backslashed(s, i)) {
            i++;
            continue;
          }
          const e = spanAt(s, i, rd.fenceBreak);
          let r = 0;
          while (s[i + r] === "`") r++;
          i = e >= 0 ? e : i + r;
          continue;
        }
      }
      const region = atStart ? regions?.get(i) : undefined;
      if (region !== undefined) {
        i = Math.min(region, s.length);
        continue;
      }
      if (rd.math !== "off" && s[i] === "$" && !escaped(i)) {
        const e = mathAt(s, i, rd.math, escaped);
        if (e >= 0) {
          i = e;
          continue;
        }
      }
      if (rd.html && s.startsWith("<!--", i)) {
        const e = s.indexOf("-->", i + 4);
        i = e < 0 ? s.length : e + 3;
        continue;
      }
      if (rd.tpl && s.startsWith("<%", i)) {
        const e = s.indexOf("%>", i + 2);
        i = e < 0 ? lineEnd(s, i) : e + 2;
        continue;
      }
    }
    if (rd.pct3 === "right" && s[i] === "%" && s[i + 1] === "%" && s[i + 2] === "%") {
      let e = i;
      while (s[e] === "%") e++;
      if ((e - i) % 2 === 1) {
        i++;
        continue;
      }
    }
    if (s.startsWith("%%", i) && i >= calloutEnd && !escaped(i)) {
      if (open < 0) open = i;
      else {
        mark(open, i + 2);
        open = -1;
      }
      i += 2;
      continue;
    }
    i++;
  }
  if (open >= 0) mark(open, s.length);
  return hide;
}

const READINGS: Reading[] = [];
for (const code of ["none", "sequential", "first"] as const)
  for (const esc of ["off", "simple", "parity"] as const)
    for (const html of [false, true])
      for (const tpl of [false, true])
        for (const callout of [false, true])
          for (const pct3 of ["left", "right"] as const)
            for (const indent of ["off", "strict", "loose"] as const)
              for (const math of ["off", "para", "any", "pandoc"] as const)
                for (const fenceBreak of [false, true])
                  for (const escTick of [false, true])
                    READINGS.push({
                      code,
                      esc,
                      html,
                      tpl,
                      callout,
                      pct3,
                      indent,
                      math,
                      fenceBreak,
                      escTick,
                    });

/** The readings that can differ on this note. A switch the note cannot use is held at one value. */
function readingsFor(note: string): Reading[] {
  const uses = {
    code: /[`~]/.test(note),
    esc: note.includes("\\"),
    html: note.includes("<!--"),
    tpl: note.includes("<%"),
    callout: note.includes("[!bts-"),
    pct3: note.includes("%%%"),
    indent: /(^|\n)( {4}|\t)/.test(note),
    math: note.includes("$"),
    fenceBreak: /(^|\n)[ >]*(`{3,}|~{3,})/.test(note),
    escTick: note.includes("\\`"),
  };
  return READINGS.filter(
    (r) =>
      (uses.code || r.code === "none") &&
      (uses.esc || r.esc === "off") &&
      (uses.html || !r.html) &&
      (uses.tpl || !r.tpl) &&
      (uses.callout || !r.callout) &&
      (uses.pct3 || r.pct3 === "left") &&
      (uses.indent || r.indent === "off") &&
      (uses.math || r.math === "off") &&
      (uses.fenceBreak || !r.fenceBreak) &&
      (uses.escTick || !r.escTick),
  );
}

const TOKENS = [
  "%%",
  "%%%",
  "`",
  "``",
  "```",
  "~~~",
  "\n",
  " ",
  "SECRET",
  "> [!bts-gm]",
  ">",
  "<!--",
  "-->",
  "<%",
  "%>",
  "\\",
  "PUBLIC",
  "x",
  "    ",
  "\t",
  "$",
  "$$",
  "5",
];

/** Build a note from token indexes. Every SECRET gets its own id. */
function build(indexes: readonly number[]): { note: string; ids: number[] } {
  let note = "";
  const ids: number[] = [];
  for (const t of indexes) {
    const token = TOKENS[t] as string;
    if (token === "SECRET") {
      ids.push(ids.length);
      note += `SECRET-${ids.length - 1}x`;
    } else note += token;
  }
  return { note, ids };
}

/** The ids of the SECRET markers that survive although some reading hides them. */
function leaks(indexes: readonly number[]): { note: string; ids: number[] } | null {
  const { note, ids } = build(indexes);
  if (ids.length === 0) return null;
  const text = cleanup(sanitizeBody(note).text);
  if (selfCheck(text) !== null) return null;
  const bad = new Set<number>();
  for (const rd of readingsFor(note)) {
    const hide = hiddenChars(note, rd);
    for (const id of ids) {
      if (bad.has(id) || !text.includes(`SECRET-${id}x`)) continue;
      if (hide[note.indexOf(`SECRET-${id}x`)]) bad.add(id);
    }
  }
  return bad.size > 0 ? { note, ids: [...bad] } : null;
}

/** A small seeded generator (mulberry32), so a failure can be replayed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("the oracle itself", () => {
  const rd = (over: Partial<Reading>): Reading => ({
    code: "none",
    esc: "off",
    html: false,
    tpl: false,
    callout: false,
    pct3: "left",
    indent: "off",
    math: "off",
    fenceBreak: false,
    escTick: false,
    ...over,
  });
  const hidden = (s: string, r: Reading): string =>
    [...s].filter((_, k) => hiddenChars(s, r)[k]).join("");

  it("hides what a %% comment covers", () => {
    expect(hidden("a%%b%%c", rd({}))).toBe("%%b%%");
    expect(hidden("a%%b", rd({}))).toBe("%%b");
  });
  it("lets code shield a %% when it reads code", () => {
    expect(hidden("`%%`x%%y%%", rd({ code: "sequential" }))).toBe("%%y%%");
    expect(hidden("`%%`x%%y%%", rd({}))).toBe("%%`x%%%%");
  });
  it("lets an HTML comment shield a %% when told to", () => {
    expect(hidden("<!--%%-->%%S", rd({ html: true }))).toBe("<!--%%-->%%S");
    expect(hidden("<!--%%-->%%S", rd({}))).toBe("<!--%%-->%%");
  });
  it("reads an odd run of percent signs either way", () => {
    expect(hidden("%%%a%%", rd({}))).toBe("%%%a%%");
    expect(hidden("x%%%ab", rd({ pct3: "right" }))).toBe("%%ab");
    expect(hidden("x%%%ab", rd({}))).toBe("%%%ab");
  });
  it("lets indented code shield a %%", () => {
    expect(hidden("    %%\n%%S", rd({}))).toBe("%%\n%%");
    expect(hidden("    %%\n%%S", rd({ indent: "strict" }))).toBe("%%S");
    expect(hidden("a\n    %%\n%%S", rd({ indent: "strict" }))).toBe("%%\n%%");
    expect(hidden("a\n    %%\n%%S", rd({ indent: "loose" }))).toBe("%%S");
  });
  it("lets math shield a %%", () => {
    expect(hidden("$%%$%%S", rd({ math: "para" }))).toBe("%%S");
    expect(hidden("$$a\n\n%%\n\nb$$%%S", rd({ math: "para" }))).toBe("%%\n\nb$$%%");
    expect(hidden("$$a\n\n%%\n\nb$$%%S", rd({ math: "any" }))).toBe("%%S");
  });
  it("keeps an escaped dollar from closing math when escapes are read", () => {
    const note = "$a \\$ %% b$ %%S";
    expect(hidden(note, rd({ math: "para", esc: "simple" }))).toBe("%%S");
    expect(hidden(note, rd({ math: "para", esc: "off" }))).toBe("%% b$ %%");
  });
  it("reads pandoc-style dollar math", () => {
    expect(hidden("$ a $b %% c$ %%S", rd({ math: "pandoc" }))).toBe("%%S");
    expect(hidden("$ a $b %% c$ %%S", rd({ math: "para" }))).toBe("%% c$ %%");
    expect(hidden("costs $5 and $6 %% x$ %%S", rd({ math: "pandoc" }))).toBe("%%S");
    expect(hidden("costs $5 and $6 %% x$ %%S", rd({ math: "para" }))).toBe("%% x$ %%");
  });
  it("lets a fence line interrupt an inline span", () => {
    const note = "`\n```\n```\n`%%`%%S";
    expect(hidden(note, rd({ code: "sequential" }))).toBe("%%`%%");
    expect(hidden(note, rd({ code: "sequential", fenceBreak: true }))).toBe("%%S");
  });
  it("lets an escaped backtick stay literal", () => {
    const note = "\\``%%`%%S";
    expect(hidden(note, rd({ code: "sequential" }))).toBe("%%`%%");
    expect(hidden(note, rd({ code: "sequential", escTick: true }))).toBe("%%S");
  });
  it("hides a callout and its quoted lines", () => {
    expect(hidden("> [!bts-gm] a\n> b\nc", rd({}))).toBe("> [!bts-gm] a\n> b\n");
  });
});

describe("sanitizeBody against the oracle", () => {
  it("has no leak in a seeded random sample of 6000 notes", () => {
    const next = rng(20260101);
    const found: string[] = [];
    for (let n = 0; n < 6000; n++) {
      const len = 3 + Math.floor(next() * 12);
      const idx = Array.from({ length: len }, () => Math.floor(next() * TOKENS.length));
      const hit = leaks(idx);
      if (hit) found.push(JSON.stringify(hit));
    }
    expect(found.slice(0, 5)).toEqual([]);
  });

  it("has no leak on the round 4 pandoc reproducers", () => {
    const toks = (words: string[]): number[] => words.map((t) => TOKENS.indexOf(t));
    const spaced = toks([
      "$",
      " ",
      "x",
      " ",
      "$",
      "x",
      " ",
      "%%",
      " ",
      "x",
      "$",
      " ",
      "%%",
      "SECRET",
    ]);
    const digit = toks([
      "x",
      " ",
      "$",
      "5",
      " ",
      "x",
      " ",
      "$",
      "5",
      " ",
      "%%",
      " ",
      "x",
      "$",
      " ",
      "%%",
      "SECRET",
    ]);
    expect(leaks(spaced)).toBeNull();
    expect(leaks(digit)).toBeNull();
  });

  it("has no leak in a seeded sample of dollar-heavy notes", () => {
    // Pandoc-style math needs spaces, digits and several dollars in one paragraph.
    const set = ["$", "5", " ", "x", "%%", "SECRET", "\\"].map((t) => TOKENS.indexOf(t));
    const next = rng(20261226);
    const found: string[] = [];
    for (let n = 0; n < 6000; n++) {
      const len = 8 + Math.floor(next() * 8);
      const idx = Array.from({ length: len }, () => set[Math.floor(next() * set.length)] as number);
      const hit = leaks(idx);
      if (hit) found.push(JSON.stringify(hit));
    }
    expect(found.slice(0, 5)).toEqual([]);
  });

  it("has no leak in an exhaustive enumeration of short notes", () => {
    const found: string[] = [];
    const all = TOKENS.map((_, k) => k);
    // Every note of up to 3 tokens.
    const walk = (prefix: number[], depth: number, set: number[]): void => {
      if (prefix.length > 0) {
        const hit = leaks(prefix);
        if (hit) found.push(JSON.stringify(hit));
      }
      if (depth === 0) return;
      for (const t of set) walk([...prefix, t], depth - 1, set);
    };
    walk([], 3, all);
    // Every note of up to 5 tokens from the tokens that matter for pairing.
    const core = ["%%", "`", "```", "\n", "SECRET", "<!--", "-->", "<%", "%>", "\\"].map((t) =>
      TOKENS.indexOf(t),
    );
    walk([], 4, core);
    // Indented code and math, with the marks they interact with.
    const shield = ["%%", "\n", "    ", "\t", "$", "$$", "SECRET", "`"].map((t) =>
      TOKENS.indexOf(t),
    );
    walk([], 4, shield);
    // Escaped dollars: the backslash, the dollars and the marks they interact with.
    const escDollar = ["%%", "\n", "$", "$$", "\\", "SECRET"].map((t) => TOKENS.indexOf(t));
    walk([], 5, escDollar);
    expect(found.slice(0, 5)).toEqual([]);
  }, 30_000);
});

/**
 * The export leaves out a note whose `%%` markers are not clean, so for the notes it keeps the
 * sanitiser must hide every SECRET any reading hides (without help from the final selfCheck), and
 * every reading must agree on what is hidden, so "clean" really means "unambiguous".
 */
function cleanProblem(indexes: readonly number[]): string | null {
  const { note, ids } = build(indexes);
  if (ids.length === 0 || !commentMarkersClean(note)) return null;
  const text = sanitizeBody(note).text;
  const readings = readingsFor(note);
  const first = hiddenChars(note, readings[0] as Reading);
  for (const rd of readings) {
    const hide = hiddenChars(note, rd);
    if (hide.some((h, k) => h !== first[k])) return `readings disagree: ${JSON.stringify(note)}`;
    for (const id of ids) {
      const at = note.indexOf(`SECRET-${id}x`);
      if (hide[at] && text.includes(`SECRET-${id}x`)) return `leak: ${JSON.stringify(note)}`;
    }
  }
  return null;
}

describe("clean notes against the oracle", () => {
  it("never leaks and never reads two ways, in a seeded random sample", () => {
    const next = rng(20261225);
    const found: string[] = [];
    for (let n = 0; n < 6000; n++) {
      const len = 3 + Math.floor(next() * 12);
      const idx = Array.from({ length: len }, () => Math.floor(next() * TOKENS.length));
      const bad = cleanProblem(idx);
      if (bad) found.push(bad);
    }
    expect(found.slice(0, 5)).toEqual([]);
  });

  it("never leaks and never reads two ways, in an exhaustive enumeration", () => {
    const found: string[] = [];
    const walk = (prefix: number[], depth: number, set: number[]): void => {
      if (prefix.length > 0) {
        const bad = cleanProblem(prefix);
        if (bad) found.push(bad);
      }
      if (depth === 0) return;
      for (const t of set) walk([...prefix, t], depth - 1, set);
    };
    const pick = (names: string[]): number[] => names.map((t) => TOKENS.indexOf(t));
    walk(
      [],
      3,
      TOKENS.map((_, k) => k),
    );
    walk([], 4, pick(["%%", "`", "```", "\n", "SECRET", "<!--", "-->", "<%", "%>", "\\"]));
    walk([], 4, pick(["%%", "\n", "    ", "\t", "$", "$$", "SECRET", "`"]));
    walk([], 5, pick(["%%", "\n", "$", "$$", "\\", "SECRET"]));
    walk([], 5, pick(["%%", " ", "$", "5", "SECRET", "\n"]));
    // Fence lines and escaped backticks (round 5).
    walk([], 6, pick(["%%", "`", "```", "\n", "SECRET", "\\"]));
    expect(found.slice(0, 5)).toEqual([]);
  }, 30_000);

  it("keeps a non-vacuous share of notes clean and hiding a secret", () => {
    // Guards the property above against passing because nothing is ever clean.
    let clean = 0;
    for (const note of [
      "a %%SECRET-0x%% b",
      "%%SECRET-0x%% %%SECRET-1x%%",
      "> [!bts-gm]\n> SECRET-0x",
    ]) {
      if (commentMarkersClean(note)) clean++;
    }
    expect(clean).toBe(3);
  });
});
