import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseNote } from "../../src/core/frontmatter";
import { patchFrontmatter } from "../../src/core/edit/frontmatter-edit";

const SALT = "template-vault/campaigns/salt-road";
const session1 = readFileSync(`${SALT}/sessions/Session 1.md`, "utf8");
const session2 = readFileSync(`${SALT}/sessions/Session 2.md`, "utf8");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe("patchFrontmatter", () => {
  it("sets a key and reads it back", () => {
    const out = patchFrontmatter(session2, { set: { "bts-status": "played" } });
    expect(parseNote(out).frontmatter?.["bts-status"]).toBe("played");
    expect(parseNote(out).body).toBe(parseNote(session2).body);
  });

  it("writes dates and links double-quoted", () => {
    const out = patchFrontmatter(session2, {
      set: { "bts-played": "2026-12-25", "bts-next": "[[Session 3]]" },
    });
    expect(out).toContain('bts-played: "2026-12-25"');
    expect(out).toContain('bts-next: "[[Session 3]]"');
  });

  it("writes plain strings, numbers and booleans plain", () => {
    const out = patchFrontmatter(session2, {
      set: { "bts-status": "played", "bts-session": 3, flag: true },
    });
    expect(out).toContain("bts-status: played");
    expect(out).toContain("bts-session: 3");
    expect(out).toContain("flag: true");
  });

  it("dedupes list items and leaves other lines identical", () => {
    const out = patchFrontmatter(session1, {
      addToList: { "bts-npcs": ["[[Maro Pell]]", "[[Hedda Crane]]"] },
    });
    const before = session1.split("\n");
    const after = out.split("\n");
    const idx = before.indexOf('  - "[[Captain Bram Dowd]]"');
    expect(after[idx + 1]).toBe('  - "[[Hedda Crane]]"');
    after.splice(idx + 1, 1);
    expect(after).toEqual(before);
  });

  it("dedupes ignoring case and brackets", () => {
    const out = patchFrontmatter(session1, { addToList: { "bts-npcs": ["maro pell"] } });
    expect(out).toBe(session1);
  });

  it("creates a missing list key", () => {
    const out = patchFrontmatter(session2, { addToList: { "bts-loot": ["[[Brass Compass]]"] } });
    expect(parseNote(out).frontmatter?.["bts-loot"]).toEqual(["[[Brass Compass]]"]);
    expect(out).toContain('  - "[[Brass Compass]]"');
  });

  it("turns a scalar into a list", () => {
    const text = '---\nbts-type: npc\nbts-threads: "[[A]]"\n---\nBody\n';
    const out = patchFrontmatter(text, { addToList: { "bts-threads": ["[[B]]"] } });
    expect(out).toContain('  - "[[A]]"');
    expect(out).toContain('  - "[[B]]"');
  });

  it("removes keys, and removes a key set to empty", () => {
    const out = patchFrontmatter(session1, { remove: ["bts-encounters"], set: { "fc-end": "" } });
    const fm = parseNote(out).frontmatter ?? {};
    expect("bts-encounters" in fm).toBe(false);
    expect("fc-end" in fm).toBe(false);
    expect(fm["bts-played"]).toBeDefined();
  });

  it("keeps CRLF line endings", () => {
    const crlf = session2.replace(/\n/g, "\r\n");
    const out = patchFrontmatter(crlf, { set: { "bts-status": "played" } });
    expect(out.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(out).not.toMatch(/[^\r]\n/);
    expect(parseNote(out).frontmatter?.["bts-status"]).toBe("played");
  });

  it("adds a block to a note with no frontmatter", () => {
    const out = patchFrontmatter("# Title\n", { set: { "bts-type": "npc" } });
    expect(out).toBe("---\nbts-type: npc\n---\n# Title\n");
  });

  it("returns unparseable frontmatter unchanged", () => {
    const bad = "---\nkey: [unclosed\n---\nBody\n";
    expect(patchFrontmatter(bad, { set: { a: "b" } })).toBe(bad);
  });

  it("returns every template-vault note byte-identical for a no-op patch", () => {
    const files = walk("template-vault").filter((f) => f.endsWith(".md"));
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(patchFrontmatter(text, {})).toBe(text);
    }
  });
});
