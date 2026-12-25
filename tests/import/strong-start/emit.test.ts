import { describe, expect, it } from "vitest";
import { parseNote } from "../../../src/core/frontmatter";
import { emitEntries, patchNote } from "../../../src/core/import/strong-start/emit";

describe("emitEntries", () => {
  it("writes numbers and booleans bare", () => {
    expect(
      emitEntries(
        [
          ["a", 3],
          ["b", true],
          ["c", false],
          ["d", 0.5],
        ],
        "\n",
      ),
    ).toBe("a: 3\nb: true\nc: false\nd: 0.5\n");
  });
  it("writes simple lowercase words bare and quotes everything else", () => {
    expect(
      emitEntries(
        [
          ["a", "session"],
          ["b", "session-zero"],
          ["c", "[[Mill]]"],
          ["d", "2026-07-18"],
          ["e", "Ashfall Reach"],
          ["f", "yes"],
          ["g", "null"],
          ["h", 'say "hi"'],
          ["i", "1/8"],
        ],
        "\n",
      ),
    ).toBe(
      [
        "a: session",
        "b: session-zero",
        'c: "[[Mill]]"',
        'd: "2026-07-18"',
        'e: "Ashfall Reach"',
        'f: "yes"',
        'g: "null"',
        'h: "say \\"hi\\""',
        'i: "1/8"',
        "",
      ].join("\n"),
    );
  });
  it("writes arrays as block lists and skips empty arrays, undefined and empty strings", () => {
    expect(
      emitEntries(
        [
          ["list", ["[[Ann]]", "bob", 4]],
          ["none", []],
          ["u", undefined],
          ["e", ""],
        ],
        "\n",
      ),
    ).toBe('list:\n  - "[[Ann]]"\n  - bob\n  - 4\n');
  });
  it("uses the given newline", () => {
    expect(
      emitEntries(
        [
          ["a", 1],
          ["l", ["x"]],
        ],
        "\r\n",
      ),
    ).toBe("a: 1\r\nl:\r\n  - x\r\n");
  });
});

const ENTRIES: [string, unknown][] = [
  ["bts-type", "session"],
  ["bts-campaign", "[[Ashfall Reach]]"],
  ["bts-steps-done", ["characters"]],
];
const ADDED = {
  "bts-type": "session",
  "bts-campaign": "[[Ashfall Reach]]",
  "bts-steps-done": ["characters"],
};

describe("patchNote", () => {
  it("inserts before the closing fence and appends the body", () => {
    const text = "---\ntitle: One\nlazyCampaign:\n  type: session\n---\n# Heading\n\nText.\n";
    const out = patchNote(text, ENTRIES, "## Added\n\n- x\n");
    expect(out).toBe(
      "---\ntitle: One\nlazyCampaign:\n  type: session\n" +
        'bts-type: session\nbts-campaign: "[[Ashfall Reach]]"\nbts-steps-done:\n  - characters\n' +
        "---\n# Heading\n\nText.\n\n## Added\n\n- x\n",
    );
    expect(parseNote(out as string).frontmatter).toEqual({
      ...parseNote(text).frontmatter,
      ...ADDED,
    });
  });

  it("keeps the original frontmatter text as a prefix", () => {
    const fm = "---\ntitle: One\nn: 2\n";
    const out = patchNote(`${fm}---\nBody\n`, ENTRIES, "");
    expect(out?.startsWith(fm)).toBe(true);
    expect(out?.endsWith("---\nBody\n")).toBe(true);
  });

  it("uses CRLF when the note does", () => {
    const text = "---\r\ntitle: One\r\n---\r\nBody\r\n";
    const out = patchNote(text, [["bts-type", "npc"]], "## Added\n\n- x\n") as string;
    expect(out).toBe(
      "---\r\ntitle: One\r\nbts-type: npc\r\n---\r\nBody\r\n\r\n## Added\r\n\r\n- x\r\n",
    );
    expect(out.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("adds a newline before the body when the note has no final newline", () => {
    const text = "---\ntitle: One\n---\nBody";
    expect(patchNote(text, [["bts-type", "npc"]], "## Added\n")).toBe(
      "---\ntitle: One\nbts-type: npc\n---\nBody\n\n## Added\n",
    );
  });

  it("does not add a trailing newline when there is no body to append", () => {
    const text = "---\ntitle: One\n---\nBody";
    expect(patchNote(text, [["bts-type", "npc"]], "")).toBe(
      "---\ntitle: One\nbts-type: npc\n---\nBody",
    );
  });

  it("handles frontmatter that ends with a block scalar", () => {
    const text = "---\ntitle: One\nnotes: |\n  line one\n  line two\n---\nBody\n";
    const out = patchNote(text, ENTRIES, "") as string;
    const fm = parseNote(out).frontmatter;
    expect(fm).toEqual({ ...parseNote(text).frontmatter, ...ADDED });
    expect(fm?.notes).toBe("line one\nline two\n");
  });

  it("handles frontmatter that ends with a flow collection", () => {
    const text = "---\ntitle: One\ntags: [a, b]\n---\nBody\n";
    const fm = parseNote(patchNote(text, ENTRIES, "") as string).frontmatter;
    expect(fm).toEqual({ ...parseNote(text).frontmatter, ...ADDED });
  });

  it("handles a closing fence with no newline after it and an empty block", () => {
    expect(patchNote("---\na: 1\n---", [["b", 2]], "")).toBe("---\na: 1\nb: 2\n---");
    expect(patchNote("---\n---\nBody\n", [["b", 2]], "")).toBe("---\nb: 2\n---\nBody\n");
  });

  it("returns null without a parsable frontmatter block", () => {
    expect(patchNote("# Just a note\n", ENTRIES, "x\n")).toBeNull();
    expect(patchNote("---\na: [1\n---\nBody\n", ENTRIES, "")).toBeNull();
  });

  it("returns the text unchanged with no entries and no body", () => {
    const text = "---\na: 1\n---\nBody";
    expect(patchNote(text, [], "")).toBe(text);
  });
});
