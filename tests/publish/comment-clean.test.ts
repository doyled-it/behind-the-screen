import { describe, expect, it } from "vitest";
import { commentMarkersClean, sanitizeBody } from "../../src/core/publish/strip";

describe("commentMarkersClean: clean bodies", () => {
  it.each([
    ["no marker", "Just text.\n\nMore text."],
    ["empty", ""],
    ["one closed pair", "a %%GM note%% b"],
    ["several pairs", "a %%one%% b %%two%% c %%three%%"],
    ["a pair spanning lines", "a\n%%GM\nnote\n\nmore%%\nb"],
    ["a pair in a list", "- item %%GM%% here\n- next"],
    ["a pair in a quote", "> quoted %%GM%% text"],
    ["a pair next to code that has no marker", "`code` %%GM%% x\n```\nfence\n```"],
    ["a single percent sign", "50% off and 100% sure"],
  ])("%s", (_name, body) => {
    expect(commentMarkersClean(body)).toBe(true);
  });
});

describe("commentMarkersClean: unclean bodies", () => {
  it.each([
    ["a lone marker", "a %% b"],
    ["three markers", "%%a%% b %%c"],
    ["a marker in a fence", "```\n%%\n```\n%%x%%"],
    ["a closed pair in a fence", "```\n%%a%%\n```"],
    ["a marker in inline code", "use `%%` here %%x%%"],
    ["a marker in indented code", "x\n\n    %%\n\n%%y%%"],
    ["a marker in math", "$%%$ %%x%%"],
    ["a marker in an HTML comment", "<!-- %% --> %%x%%"],
    ["a marker in a Templater tag", "<% tp %% x %> %%y%%"],
    ["an escaped marker", "\\%% %%x%%"],
    ["a run of three percent signs", "%%%a%%"],
    ["a run of four percent signs", "x %%%% y"],
    ["an unterminated trailing comment", "public\n\n%% GM only"],
    ["a marker on a callout opener", "> [!bts-gm] %%\n\n%%x%%"],
    // Round 1 reproducers.
    ["r1 A: fenced marker then trailing comment", "```\n%%\n```\n\n%%\nSECRET-leak"],
    [
      "r1 B: inline marker then trailing comment",
      "The escape is `%%` here.\n\n%% GM only: SECRET-inline",
    ],
    // Round 2 reproducers.
    ["r2 html", "<!--%%-->%%SECRET-1x"],
    ["r2 html realistic", "PUBLIC-a\n\n<!-- todo: close with %% -->\n\n%% GM: SECRET-html tail"],
    ["r2 callout", "> [!bts-gm]%%\n\n%%SECRET-1x"],
    ["r2 templater", "<%%>%%SECRET-1x"],
    ["r2 span in comment", "%%`%%`SECRET-1x"],
    ["r2 escaped in span", "`%%\\%%`SECRET-1x"],
    // Round 3 reproducers.
    ["r3 indented", "    %%\n%%SECRET"],
    ["r3 inline math", "$%%$%%SECRET"],
    ["r3 block math", "$$%%$$\n\n%%SECRET-mathblock"],
    // Round 4 reproducers.
    ["r4 tab indented", "\t%%\n%%SECRET"],
    ["r4 indented after blank", "x\n\n    %%\n\n%%SECRET"],
    ["r4 whitespace only", "\t%%\n%%> [!bts-gm]"],
    ["r4 one markup char", "\t>%%\n%%~~~"],
    ["r4 list indent", "\t- %%\n%%[!bts-"],
    ["r4 escaped dollar", "$a \\$ %% b$ %%SECRET"],
    ["r4 escaped dollar block", "$$a \\$$ %% b$$\n\n%%SECRET-esc3"],
  ])("%s", (_name, body) => {
    expect(commentMarkersClean(body)).toBe(false);
  });
});

describe("pandoc-style dollar math", () => {
  // An opening `$` is followed by a non-space; a closing `$` is preceded by a non-space and not
  // followed by a digit. A `%%` inside such a span is literal, so these notes are unclean.
  const cases = [
    ["r4 spaced dollar", "$ a $b %% c$ %%SECRET-sp"],
    ["r4 digit dollar", "costs $5 and $6 %% x$ %%SECRET-digit"],
  ] as const;
  it.each(cases)("%s is unclean", (_name, body) => {
    expect(commentMarkersClean(body)).toBe(false);
  });
  it.each(cases)("%s leaks nothing through sanitizeBody", (_name, body) => {
    expect(sanitizeBody(body).text).not.toContain("SECRET");
  });
  it("still treats prose with dollar amounts and a closed pair as clean", () => {
    expect(commentMarkersClean("costs $5 and $6 %%GM%% end")).toBe(true);
  });
});
