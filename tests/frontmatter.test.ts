import { describe, expect, it } from "vitest";
import { parseNote } from "../src/core/frontmatter";

describe("parseNote", () => {
  it("returns no frontmatter for a note without a block", () => {
    expect(parseNote("# Title\n\nbody")).toEqual({ frontmatter: null, body: "# Title\n\nbody" });
  });

  it("parses a frontmatter block and returns the body", () => {
    const note = parseNote("---\nbts-type: campaign\nbts-standard: 1\n---\n\nHello");
    expect(note.frontmatter).toEqual({ "bts-type": "campaign", "bts-standard": 1 });
    expect(note.body.trim()).toBe("Hello");
  });

  it("reads an unquoted date as a Date, as Dataview does", () => {
    const note = parseNote("---\nbts-played: 2026-12-19\n---\n");
    expect(note.frontmatter?.["bts-played"]).toBeInstanceOf(Date);
  });

  it("keeps a quoted date as a string", () => {
    const note = parseNote('---\nbts-played: "2026-12-19"\n---\n');
    expect(note.frontmatter?.["bts-played"]).toBe("2026-12-19");
  });

  it("reads an unquoted wikilink as nested arrays, not a string", () => {
    const note = parseNote("---\nbts-campaign: [[Example Campaign]]\n---\n");
    expect(Array.isArray(note.frontmatter?.["bts-campaign"])).toBe(true);
  });

  it("handles CRLF line endings", () => {
    const note = parseNote("---\r\nbts-type: npc\r\n---\r\nbody");
    expect(note.frontmatter).toEqual({ "bts-type": "npc" });
  });

  it("reports malformed YAML as a parse error without throwing", () => {
    const note = parseNote("---\nkey: [unclosed\n---\n");
    expect(note.frontmatter).toBeNull();
    expect(note.parseError).toBeTypeOf("string");
  });

  it("treats an empty block as an empty object", () => {
    expect(parseNote("---\n---\nbody").frontmatter).toEqual({});
  });
});
