import { describe, expect, it } from "vitest";
import { commentMarkersClean, sanitizeBody } from "../../src/core/publish/strip";

const FENCE_SPAN = "`\n```\n```\n`%%`%%SECRET-3";
const ESCAPED_TICK = "\\``%%`%%SECRET-1";

describe("round 5: fence-interrupted spans and escaped backticks", () => {
  it("treats a span that crosses a fence opener line as unclean", () => {
    expect(commentMarkersClean(FENCE_SPAN)).toBe(false);
  });
  it("leaves no SECRET from the fence-interrupted span", () => {
    expect(sanitizeBody(FENCE_SPAN).text).not.toContain("SECRET");
  });
  it("treats a backslash before a backtick as unclean", () => {
    expect(commentMarkersClean(ESCAPED_TICK)).toBe(false);
  });
  it("leaves no SECRET from the escaped backtick", () => {
    expect(sanitizeBody(ESCAPED_TICK).text).not.toContain("SECRET");
  });
  it.each(["<", "$", "%"])(
    "treats a backslash before a special character as unclean given a comment (%s)",
    (c) => {
      expect(commentMarkersClean(`a \\${c} b %% x %% c`)).toBe(false);
    },
  );
  it("still accepts a plain closed comment, inline code and a closed fence", () => {
    expect(commentMarkersClean("a `code` b %% hid %% c")).toBe(true);
    expect(commentMarkersClean("```\ncode\n```\n%% hid %%\n`x`")).toBe(true);
    expect(commentMarkersClean("a\\b %% hid %% c")).toBe(true);
  });
  it("ignores a backslash when there is no %%", () => {
    expect(commentMarkersClean("a \\` b \\$ c")).toBe(true);
  });
});
