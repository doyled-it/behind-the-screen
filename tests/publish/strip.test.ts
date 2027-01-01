import { describe, expect, it } from "vitest";
import { sanitizeBody } from "../../src/core/publish/strip";

const S = "SECRET-X";
const BEFORE = "PUBLIC-before";
const AFTER = "PUBLIC-after";

function clean(text: string): string {
  return sanitizeBody(text).text;
}

/** The secret is gone and both neighbours survive. */
function expectRemoved(input: string): string {
  const out = clean(input);
  expect(out).not.toContain("SECRET-");
  expect(out).toContain(BEFORE);
  expect(out).toContain(AFTER);
  return out;
}

function wrap(middle: string): string {
  return `${BEFORE}\n\n${middle}\n\n${AFTER}\n`;
}

describe("sanitizeBody: gm callouts", () => {
  it("removes a plain bts-gm callout", () => {
    expectRemoved(wrap(`> [!bts-gm] Title\n> ${S} line one\n> ${S} line two`));
  });

  it("removes a folded callout", () => {
    expectRemoved(wrap(`> [!bts-gm]- Title\n> ${S}`));
    expectRemoved(wrap(`> [!bts-gm]+ Title\n> ${S}`));
  });

  it("matches the type case-insensitively", () => {
    expectRemoved(wrap(`> [!BTS-GM]\n> ${S}`));
    expectRemoved(wrap(`> [!Bts-Gm]\n> ${S}`));
  });

  it("removes any bts- callout type", () => {
    expectRemoved(wrap(`> [!bts-secret]\n> ${S}`));
    expectRemoved(wrap(`> [!bts-future-type] ${S} in the title\n> more`));
  });

  it("removes a callout with metadata", () => {
    expectRemoved(wrap(`> [!bts-gm|x] ${S}\n> ${S}`));
  });

  it("removes a callout with no space after the quote marker", () => {
    expectRemoved(wrap(`>[!bts-gm]\n>${S}`));
  });

  it("removes a callout with tabs and trailing spaces", () => {
    expectRemoved(wrap(`>\t[!bts-gm]   \t\n>\t${S}   \n>${S}\t`));
    expectRemoved(wrap(`\t> [!bts-gm]\n\t> ${S}`));
    expectRemoved(wrap(`   >  \t [!bts-gm]  \n   > ${S}`));
  });

  it("removes a callout inside a list item", () => {
    expectRemoved(wrap(`- item\n  > [!bts-gm]\n  > ${S}`));
    expectRemoved(wrap(`- > [!bts-gm]\n  > ${S}`));
    expectRemoved(wrap(`1. > [!bts-gm]\n   > ${S}`));
  });

  it("removes a callout inside a list inside a quote", () => {
    expectRemoved(wrap(`> - item\n>   - > [!bts-gm]\n>     > ${S}`));
    expectRemoved(wrap(`> 1. > [!bts-gm]\n>    > ${S}\n>    > ${S}`));
  });

  it("removes a nested child callout and keeps the parent", () => {
    const out = expectRemoved(
      wrap(
        `> [!note] Parent\n> PUBLIC-parent-top\n> > [!bts-gm]\n> > ${S}\n>\n> PUBLIC-parent-end`,
      ),
    );
    expect(out).toContain("PUBLIC-parent-top");
    expect(out).toContain("PUBLIC-parent-end");
  });

  it("removes a callout nested two deep", () => {
    expectRemoved(wrap(`> [!note]\n> > [!tip]\n> > > [!bts-gm]\n> > > ${S}`));
  });

  it("removes a lazy continuation line", () => {
    expectRemoved(wrap(`> [!bts-gm]\n> first\n${S} lazy line\n${S} second lazy line`));
  });

  it("removes a lazy line directly after the opener", () => {
    expectRemoved(wrap(`> [!bts-gm] ${S}\n${S} lazy`));
  });

  it("removes quote-blank lines inside the callout", () => {
    expectRemoved(wrap(`> [!bts-gm]\n> ${S}\n>\n> ${S}\n>   \n> ${S}`));
  });

  it("ends the callout at a blank line and keeps a following visible quote", () => {
    const out = expectRemoved(wrap(`> [!bts-gm]\n> ${S}\n\n> [!note] Visible\n> PUBLIC-quote`));
    expect(out).toContain("PUBLIC-quote");
  });

  it("ends a nested callout at an empty line of lower depth", () => {
    const out = clean(`> > [!bts-gm]\n> > ${S}\n>\n> PUBLIC-outer\n`);
    expect(out).not.toContain("SECRET-");
    expect(out).toContain("PUBLIC-outer");
  });

  it("removes several callouts in one note", () => {
    expectRemoved(wrap(`> [!bts-gm]\n> ${S}\n\nPUBLIC-mid\n\n> [!bts-gm]\n> ${S}`));
  });

  it("removes a callout at the very start and the very end of the text", () => {
    expect(clean(`> [!bts-gm]\n> ${S}`)).not.toContain("SECRET-");
    expect(clean(`> [!bts-gm]\n> ${S}\n\n${AFTER}`)).toContain(AFTER);
  });

  it("removes an opener that has no quote marker", () => {
    expect(clean(`${BEFORE}\n\n[!bts-gm] ${S}\n${S}\n\n${AFTER}`)).not.toContain("SECRET-");
  });

  it("leaves non-bts callouts alone", () => {
    const text = `> [!note] Visible\n> PUBLIC-note\n\n> [!warning]- Folded\n> PUBLIC-warn\n`;
    expect(clean(text)).toBe(text);
  });

  it("does not treat bts text mid-line as an opener", () => {
    const text = "A plain line about [!bts-gm] in prose.\n";
    expect(clean(text)).toBe(text);
  });
});

describe("sanitizeBody: Obsidian comments", () => {
  it("removes an inline comment", () => {
    expect(clean(`${BEFORE} %%${S}%% ${AFTER}`)).toBe(`${BEFORE}  ${AFTER}`);
  });

  it("removes a comment that spans lines", () => {
    expectRemoved(wrap(`%%\n${S}\nmore ${S}\n%%`));
  });

  it("removes several comments in one line", () => {
    const out = clean(`a %%${S}%% b %%${S}%% c`);
    expect(out).toBe("a  b  c");
  });

  it("removes everything after an unterminated comment", () => {
    const out = clean(`${BEFORE}\n\n%% ${S}\n\n${S} more\n`);
    expect(out).not.toContain("SECRET-");
    expect(out).toContain(BEFORE);
  });

  it("removes a comment inside a code span", () => {
    expect(clean(`see \`%%${S}%%\` here`)).not.toContain("SECRET-");
  });

  it("removes a comment inside a visible callout", () => {
    const out = clean(`> [!note]\n> PUBLIC-n %%${S}%% tail\n`);
    expect(out).not.toContain("SECRET-");
    expect(out).toContain("PUBLIC-n");
    expect(out).toContain("tail");
  });

  it("pairs markers in order, so three markers leave an unterminated third", () => {
    const out = clean(`a %%x%% b %% ${S}`);
    expect(out).not.toContain("SECRET-");
    expect(out).toContain("a ");
  });
});

describe("sanitizeBody: HTML comments", () => {
  it("removes a one-line comment", () => {
    expect(clean(`a <!-- ${S} --> b`)).toBe("a  b");
  });

  it("removes a multi-line comment", () => {
    expectRemoved(wrap(`<!--\n${S}\n${S}\n-->`));
  });

  it("removes everything after an unterminated comment", () => {
    const out = clean(`${BEFORE}\n\n<!-- ${S}\n\n${S}\n`);
    expect(out).not.toContain("SECRET-");
    expect(out).toContain(BEFORE);
  });

  it("does not stop at the degenerate close in <!-->", () => {
    expect(clean(`<!--> ${S} -->`)).not.toContain("SECRET-");
  });
});

describe("sanitizeBody: fenced code", () => {
  it("removes a backtick fence", () => {
    expectRemoved(wrap("```dataview\nLIST " + S + "\n```"));
  });

  it("removes a tilde fence", () => {
    expectRemoved(wrap(`~~~\n${S}\n~~~`));
  });

  it("closes a fence only with a fence at least as long", () => {
    expectRemoved(wrap("````\n```\n" + S + "\n```\n" + S + "\n````"));
  });

  it("does not close a backtick fence with a tilde fence", () => {
    expectRemoved(wrap("```\n" + S + "\n~~~\n" + S + "\n```"));
  });

  it("removes everything after an unterminated fence", () => {
    const out = clean(`${BEFORE}\n\n\`\`\`js\n${S}\n\n${S}\n`);
    expect(out).not.toContain("SECRET-");
    expect(out).toContain(BEFORE);
  });

  it("removes any language, including statblock, encounter and tracker", () => {
    for (const lang of ["statblock", "encounter", "tracker", "dataviewjs", "templater", ""]) {
      expectRemoved(wrap("```" + lang + "\n" + S + "\n```"));
    }
  });

  it("removes a fence inside a visible callout", () => {
    const out = clean(
      "> [!note]\n> PUBLIC-n\n> ```dataview\n> LIST " + S + "\n> ```\n> PUBLIC-n2\n",
    );
    expect(out).not.toContain("SECRET-");
    expect(out).toContain("PUBLIC-n");
    expect(out).toContain("PUBLIC-n2");
  });

  it("removes a fence inside a list item", () => {
    expectRemoved(wrap("- item\n  ```js\n  " + S + "\n  ```"));
    expectRemoved(wrap("- ```js\n  " + S + "\n  ```"));
  });

  it("removes a fence with trailing spaces and tabs on the fence lines", () => {
    expectRemoved(wrap("```js \t\n" + S + "\n```  \t"));
  });

  it("does not let a quote-prefixed line close a top-level fence", () => {
    expectRemoved(wrap("```\n" + S + "\n> ```\n" + S + "\n```"));
  });

  it("does not let an indented fence of four spaces close a top-level fence", () => {
    expectRemoved(wrap("```\n" + S + "\n    ```\n" + S + "\n```"));
  });

  it("removes a one-line triple backtick span without swallowing the note", () => {
    const out = clean("```js " + S + "``` here\n\nPUBLIC-next\n");
    expect(out).not.toContain("SECRET-");
    expect(out).toContain("PUBLIC-next");
  });

  it("removes a fence opener at a four-space indent, even though it cannot close", () => {
    // Over-removal on purpose: four spaces cannot close a top-level fence, so it runs to the end.
    expect(clean(wrap("    ```\n    " + S + "\n    ```"))).not.toContain("SECRET-");
  });

  it("treats a stray unterminated fence among other fences as a reason to cut from the first", () => {
    const out = clean("```js\nstray\n\nPUBLIC-a\n\n```dataview\n" + S + "\n```\n\nPUBLIC-b\n");
    expect(out).not.toContain("SECRET-");
  });

  it("treats an odd number of comment markers as unbalanced and cuts from the first", () => {
    const out = clean(`${BEFORE}\n\n%% forgot to close ${S}\n\nmid\n\n%% real ${S} %%\n\n${S}\n`);
    expect(out).not.toContain("SECRET-");
    expect(out).toContain(BEFORE);
  });
});

describe("sanitizeBody: inline dynamic content", () => {
  it("removes inline Dataview", () => {
    expect(clean(`a \`= this.${S}\` b`)).toBe("a  b");
  });

  it("removes inline DataviewJS", () => {
    expect(clean(`a \`$= dv.pages("${S}")\` b`)).toBe("a  b");
  });

  it("removes inline Dataview in a double-backtick span", () => {
    expect(clean(`a \`\`= ${S}\`\` b`)).not.toContain("SECRET-");
  });

  it("removes the rest of the line after an unterminated inline Dataview", () => {
    const out = clean(`a \`= ${S} tail\nPUBLIC-next\n`);
    expect(out).not.toContain("SECRET-");
    expect(out).toContain("PUBLIC-next");
  });

  it("keeps ordinary inline code", () => {
    expect(clean("use `npm test` here")).toBe("use `npm test` here");
  });

  it("removes Templater tags", () => {
    expect(clean(`a <% tp.file.title %> b`)).toBe("a  b");
    expect(clean(`a <%* tR += "${S}" %> b`)).toBe("a  b");
    expect(clean(`a <%+ tp.x %> b <%_ y _%> c`)).toBe("a  b  c");
  });

  it("removes a multi-line Templater block", () => {
    expectRemoved(wrap(`<%*\nlet x = "${S}";\n%>`));
  });

  it("removes the rest of the line after an unterminated Templater tag", () => {
    const out = clean(`a <% ${S} tail\nPUBLIC-next\n`);
    expect(out).not.toContain("SECRET-");
    expect(out).toContain("PUBLIC-next");
  });
});

describe("sanitizeBody: input normalisation", () => {
  it("strips a leading BOM", () => {
    expect(clean("\uFEFFhello")).toBe("hello");
  });

  it("normalises CRLF and lone CR", () => {
    expect(clean("a\r\nb\rc\n")).toBe("a\nb\nc\n");
  });

  it("removes a callout written with CRLF", () => {
    expectRemoved(wrap(`> [!bts-gm]\n> ${S}`).replace(/\n/g, "\r\n"));
  });

  it("handles BOM and CRLF together", () => {
    const text = `\uFEFF${BEFORE}\r\n\r\n> [!bts-gm]\r\n> ${S}\r\n\r\n${AFTER}\r\n`;
    expectRemoved(text);
  });

  it("returns plain text unchanged", () => {
    const text = "# Heading\n\nA paragraph with **bold** and a [link](https://example.com).\n";
    expect(clean(text)).toBe(text);
  });

  it("handles the empty string", () => {
    expect(sanitizeBody("")).toEqual({
      text: "",
      counts: { callouts: 0, comments: 0, htmlComments: 0, codeBlocks: 0, dynamic: 0 },
    });
  });
});

describe("sanitizeBody: interactions between passes", () => {
  it("hides a comment that opens inside a callout and closes outside it", () => {
    const out = clean(`> [!bts-gm]\n> a %% start\n\n${S}\n%% end\n${AFTER}\n`);
    expect(out).not.toContain("SECRET-");
  });

  it("hides a comment that opens outside a callout and closes inside it", () => {
    const out = clean(`%% start\n${S}\n> [!bts-gm]\n> x %%\n${AFTER}\n`);
    expect(out).not.toContain("SECRET-");
  });

  it("hides a fence that opens inside a comment and closes outside it", () => {
    const out = clean(`%%\n\`\`\`js\n%%\n${S}\n\`\`\`\n${AFTER}\n`);
    expect(out).not.toContain("SECRET-");
  });

  it("hides a comment that opens inside a fence", () => {
    const out = clean(`\`\`\`js\nx %% y\n\`\`\`\n${S}\n%% z\n${AFTER}\n`);
    expect(out).not.toContain("SECRET-");
  });

  it("hides a fence inside a comment, and the comment's own content", () => {
    expectRemoved(wrap(`%%\n\`\`\`js\n${S}\n\`\`\`\n%%`));
  });

  it("hides a callout inside a comment", () => {
    expectRemoved(wrap(`%%\n> [!bts-gm]\n> ${S}\n%%`));
  });

  it("hides a comment inside a callout", () => {
    expectRemoved(wrap(`> [!bts-gm]\n> %% ${S} %%\n> ${S}`));
  });

  it("hides a callout opener written inside a fence", () => {
    expectRemoved(wrap("```md\n> [!bts-gm]\n> " + S + "\n```"));
  });

  it("hides a fence inside a gm callout", () => {
    expectRemoved(wrap("> [!bts-gm]\n> ```js\n> " + S + "\n> ```"));
  });

  it("hides text that only becomes a marker after another removal", () => {
    expect(clean(`%<%x%>%${S}%%y`)).not.toContain("SECRET-");
    expect(clean(`[!\`= x\`bts-gm]\n> ${S}`)).not.toContain("SECRET-");
  });

  it("hides a callout opener that only appears after a removal", () => {
    const out = clean(`>\`= x\` [!bts-gm]\n> ${S}\n`);
    expect(out).not.toContain("SECRET-");
  });
});

describe("sanitizeBody: counts", () => {
  it("reports what it removed", () => {
    const text = [
      "> [!bts-gm]",
      `> ${S}`,
      "",
      `a %%${S}%% b <!-- ${S} --> c \`= x\` d <% y %> e`,
      "",
      "```js",
      S,
      "```",
      "",
      "> [!bts-gm]",
      `> ${S}`,
      "",
    ].join("\n");
    const { counts } = sanitizeBody(text);
    expect(counts).toEqual({
      callouts: 2,
      comments: 1,
      htmlComments: 1,
      codeBlocks: 1,
      dynamic: 2,
    });
  });

  it("does not count a comment that sits inside a callout", () => {
    const { counts } = sanitizeBody(`> [!bts-gm]\n> %% ${S} %%\n`);
    expect(counts.callouts).toBe(1);
    expect(counts.comments).toBe(0);
  });
});

describe("sanitizeBody: properties", () => {
  const wrappers: ((s: string) => string)[] = [
    (s) => `> [!bts-gm]\n> ${s}`,
    (s) => `> [!bts-gm]- T\n> ${s}\n${s}`,
    (s) => `> [!BTS-SECRET]\n> ${s}`,
    (s) => `> [!note]\n> > [!bts-gm]\n> > ${s}`,
    (s) => `- item\n  > [!bts-gm]\n  > ${s}`,
    (s) => `> - > [!bts-gm]\n>   > ${s}`,
    (s) => `%% ${s} %%`,
    (s) => `%%\n${s}\n%%`,
    (s) => `<!-- ${s} -->`,
    (s) => `<!--\n${s}\n-->`,
    (s) => "```js\n" + s + "\n```",
    (s) => "~~~\n" + s + "\n~~~",
    (s) => "````\n```\n" + s + "\n```\n````",
    (s) => `\`= ${s}\``,
    (s) => `\`$= ${s}\``,
    (s) => `<% ${s} %>`,
    (s) => `<%*\n${s}\n%>`,
    (s) => `> [!note]\n> ${"```"}js\n> ${s}\n> ${"```"}`,
  ];
  const unterminated: ((s: string) => string)[] = [
    (s) => `%% ${s}`,
    (s) => `<!-- ${s}`,
    (s) => "```\n" + s,
    (s) => `<% ${s}`,
  ];

  /** A small deterministic generator so the cases are the same on every run. */
  function lcg(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1664525 + 1013904223) % 4294967296;
      return state / 4294967296;
    };
  }

  const eol = ["\n", "\r\n"];
  const pad = ["", " ", "\t", "  "];

  it("never lets the secret through, across 300 generated combinations", () => {
    const rand = lcg(42);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)] as T;
    for (let i = 0; i < 300; i++) {
      const nl = pick(eol);
      const parts: string[] = [`${BEFORE}-${i}`];
      const count = 1 + Math.floor(rand() * 3);
      for (let j = 0; j < count; j++) {
        parts.push(pick(wrappers)(`SECRET-X${i}-${j}`));
        parts.push(`${pick(pad)}PUBLIC-mid-${i}-${j}`);
      }
      // Two unterminated constructs would pair with each other, as they do in Obsidian, so a
      // note gets at most one, and it comes last.
      if (rand() < 0.3) parts.push(pick(unterminated)(`SECRET-X${i}-end`));
      const input = (rand() < 0.2 ? "\uFEFF" : "") + parts.join(`${nl}${nl}`).replace(/\n/g, nl);
      const out = clean(input);
      expect(out, input).not.toContain("SECRET-");
      expect(out, input).toContain(`${BEFORE}-${i}`);
    }
  });

  it("is idempotent", () => {
    const rand = lcg(7);
    for (let i = 0; i < 100; i++) {
      const w = wrappers[Math.floor(rand() * wrappers.length)] as (s: string) => string;
      const u = unterminated[Math.floor(rand() * unterminated.length)] as (s: string) => string;
      const input = `${BEFORE}\n\n${w("SECRET-A")}\n\nmid\n\n${rand() < 0.5 ? u("SECRET-B") : ""}\n`;
      const once = clean(input);
      expect(clean(once)).toBe(once);
    }
  });

  it("keeps the text after every terminated wrapper", () => {
    for (const w of wrappers) {
      expect(clean(`${BEFORE}\n\n${w("SECRET-Q")}\n\n${AFTER}\n`)).toContain(AFTER);
    }
  });
});

describe("sanitizeBody: %% inside code", () => {
  const noSecret = (input: string): void => {
    const out = clean(input);
    expect(out, JSON.stringify(input)).not.toContain("SECRET-");
  };

  it("hides a trailing comment after a fenced block that holds one %%", () => {
    noSecret("```\n%%\n```\n%%\nSECRET-leak\n");
  });

  it("hides a trailing comment after inline code that holds %%", () => {
    noSecret("The escape is `%%` here.\n\n%% GM only: SECRET-inline note continues");
  });

  it("hides a closed comment after an odd number of %% in a fence", () => {
    noSecret("```\n%%\n```\n\n%% SECRET-closed %%\n\nPUBLIC-tail\n");
  });

  it("hides text after a comment that contains a fence opener", () => {
    noSecret("%% note ``` more %%\n\nPUBLIC-a\n\n%% SECRET-after");
    noSecret("%%\n```\n%%\n\n%% SECRET-two\n");
    noSecret("%%\n```js\nx\n%%\nSECRET-in-fence-reading\n```\n");
  });

  it("hides comments around two fences with %% between them", () => {
    noSecret("```\na\n```\n%% SECRET-between\n```\nb\n```\n%% x\n%% SECRET-end");
    noSecret("```\n%%\n```\n%%\n```\n%%\n```\n%% SECRET-last");
  });

  it("handles inline spans of two and three backticks", () => {
    noSecret("a ``x %% y`` b\n\n%% SECRET-double");
    noSecret("a ```x %% y``` b\n\n%% SECRET-triple");
    noSecret("a `` ` %% `` b\n\n%% SECRET-nested");
    noSecret("a `unclosed %% b %%\n\n%% SECRET-unclosed-span");
  });

  it("handles escaped and tripled percent signs under either reading", () => {
    noSecret("x \\%% y\n\n%% SECRET-escaped");
    noSecret("x \\%% y %% SECRET-escaped-pair %%");
    noSecret("%%% SECRET-triple %%\nmore");
    noSecret("x %%% y %%\n\n%% SECRET-after-triple");
    noSecret("`\\%%`\n\n%% SECRET-code-escape");
  });

  it("keeps the text before the first %%", () => {
    const out = clean("PUBLIC-a `%%` PUBLIC-b\n\n%% SECRET-x %%\n\nPUBLIC-c\n");
    expect(out).toContain("PUBLIC-a");
    expect(out).not.toContain("SECRET-");
  });

  it("never leaks across 600 generated notes", () => {
    let state = 99;
    const rand = (): number => {
      state = (state * 1664525 + 1013904223) % 4294967296;
      return state / 4294967296;
    };
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
    const marks = (): string => " %% ".repeat(Math.floor(rand() * 4)).trim();
    const code = [
      (): string => `\`\`\`\n${marks()}\n\`\`\``,
      (): string => `~~~\n${marks().replace(/ /g, "\n")}\n~~~`,
      (): string => `\`${marks()}\``,
      (): string => `\`\`${marks()}\`\``,
    ];
    for (let i = 0; i < 600; i++) {
      const parts: string[] = [];
      const n = 1 + Math.floor(rand() * 6);
      let secrets = 0;
      for (let j = 0; j < n; j++) {
        const r = rand();
        if (r < 0.3) parts.push(`PUBLIC-${i}-${j}`);
        else if (r < 0.6) parts.push(`text ${pick(code)()} more`);
        else if (r < 0.75) parts.push(`%% SECRET-${i}-${secrets++} %%`);
        else if (r < 0.85) parts.push(`> [!bts-gm]\n> SECRET-${i}-${secrets++}`);
        else parts.push(`<!-- SECRET-${i}-${secrets++} -->`);
      }
      // A code-aware trailing comment, unterminated, comes last.
      if (rand() < 0.4) parts.push(`%% SECRET-${i}-${secrets++}`);
      const input = parts.join(pick(["\n\n", "\n"]));
      expect(clean(input), input).not.toContain("SECRET-");
    }
  });
});
