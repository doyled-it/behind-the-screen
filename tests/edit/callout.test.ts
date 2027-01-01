import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  addSecrets,
  appendToSection,
  listSecrets,
  newSecretId,
  readOpenSection,
  readSection,
  setOpenSection,
  tickSecrets,
} from "../../src/core/edit/callout";

const SALT = "template-vault/campaigns/salt-road/sessions";
const session1 = readFileSync(`${SALT}/Session 1.md`, "utf8");
const session2 = readFileSync(`${SALT}/Session 2.md`, "utf8");

describe("listSecrets", () => {
  it("reads ids and done state from Session 1", () => {
    const secrets = listSecrets(session1);
    expect(secrets.map((s) => [s.id, s.done])).toEqual([
      ["s-a1b2c3", true],
      ["s-d4e5f6", false],
    ]);
    expect(secrets[1]?.text).toBe("The flood was timed to the ambush.");
  });

  it("lists a secret without an id as null", () => {
    const text = "> [!bts-gm]- GM notes\n> ## Secrets and clues\n>\n> - [ ] Plain one\n";
    const [s] = listSecrets(text);
    expect(s).toMatchObject({ id: null, text: "Plain one", done: false, line: 3 });
  });

  it("returns nothing when there is no callout", () => {
    expect(listSecrets("# Note\n- [ ] not a secret\n")).toEqual([]);
  });
});

describe("tickSecrets", () => {
  it("flips only the named id", () => {
    const out = tickSecrets(session2, ["s-0d1e2f"]);
    const a = session2.split("\n");
    const b = out.split("\n");
    const diff = a.map((l, i) => [l, b[i]]).filter(([x, y]) => x !== y);
    expect(diff).toEqual([
      [
        "> - [ ] The Wardens were paid to look away during the ambush. ^s-0d1e2f",
        "> - [x] The Wardens were paid to look away during the ambush. ^s-0d1e2f",
      ],
    ]);
  });

  it("ticks an id-less task by line number", () => {
    const text = "> [!bts-gm]- GM notes\n> ## Secrets and clues\n>\n> - [ ] Plain one\n";
    const out = tickSecrets(text, [], [3]);
    expect(out).toContain("> - [x] Plain one");
  });
});

describe("addSecrets", () => {
  it("skips an existing id and appends a new one", () => {
    const out = addSecrets(session2, [
      { id: "s-7a8b9c", text: "dup" },
      { id: "s-111111", text: "Brand new clue." },
    ]);
    expect(out).not.toContain("dup");
    expect(out).toContain("> - [ ] Brand new clue. ^s-111111");
    const ids = listSecrets(out).map((s) => s.id);
    expect(ids).toEqual(["s-7a8b9c", "s-0d1e2f", "s-3a4b5c", "s-111111"]);
  });

  it("gives an id-less secret a new id, once", () => {
    const once = addSecrets(session2, [{ id: null, text: "No id here." }]);
    const added = listSecrets(once).at(-1);
    expect(added?.id).toMatch(/^s-[0-9a-f]{6}$/);
    expect(addSecrets(once, [{ id: null, text: "No id here." }])).toBe(once);
  });

  it("creates the section when the callout lacks it", () => {
    const text = "# S\n\n> [!bts-gm]- GM notes\n> ## Log\n>\n> Hello\n";
    const out = addSecrets(text, [{ id: "s-aaaaaa", text: "X" }]);
    expect(out.startsWith(text.trimEnd())).toBe(true);
    expect(listSecrets(out)).toHaveLength(1);
  });
});

describe("newSecretId", () => {
  it("is deterministic and avoids taken ids", () => {
    const a = newSecretId(new Set(), "seed");
    expect(a).toMatch(/^s-[0-9a-f]{6}$/);
    expect(newSecretId(new Set(), "seed")).toBe(a);
    const b = newSecretId(new Set([a]), "seed");
    expect(b).not.toBe(a);
    expect(b).toMatch(/^s-[0-9a-f]{6}$/);
  });
});

describe("appendToSection", () => {
  it("replaces the Not yet played placeholder in Log", () => {
    const out = appendToSection(session2, "Log", ["The party searched the toll house."]);
    expect(out).toContain("> ## Log\n>\n> The party searched the toll house.\n");
    expect(out).not.toContain("> Not yet played.");
    expect(out).toContain("## Recap\n\nNot yet played.");
  });

  it("is idempotent", () => {
    const once = appendToSection(session2, "Log", ["The party searched the toll house."]);
    expect(appendToSection(once, "Log", ["The party searched the toll house."])).toBe(once);
  });

  it("appends after existing text with a blank callout line", () => {
    const out = appendToSection(session1, "Log", ["Next day."]);
    expect(out).toContain("lost two horses doing it.\n>\n> Next day.\n");
  });

  it("continues a list without a blank line", () => {
    const out = appendToSection(session2, "Scenes", ["- Another scene."]);
    expect(out).toContain(
      "> - Decide whether to press on or wait for the water to drop.\n> - Another scene.\n",
    );
  });

  it("changes nothing outside the section", () => {
    const out = appendToSection(session2, "Log", ["x"]);
    const a = session2.split("\n");
    const b = out.split("\n");
    expect(b.filter((l) => !a.includes(l))).toEqual(["> x"]);
  });

  it("adds a callout to a note without one", () => {
    const out = appendToSection("---\nbts-type: session\n---\n\n# S\n", "Log", ["Hi"]);
    expect(out).toBe(
      "---\nbts-type: session\n---\n\n# S\n\n> [!bts-gm]- GM notes\n> ## Log\n>\n> Hi\n",
    );
  });

  it("adds a missing heading to an existing callout and moves nothing else", () => {
    const text = "# S\n\n> [!bts-gm]- GM notes\n> ## Scenes\n>\n> - one\n\n## Recap\n\nHi\n";
    const out = appendToSection(text, "Log", ["Went well."]);
    expect(out).toBe(
      "# S\n\n> [!bts-gm]- GM notes\n> ## Scenes\n>\n> - one\n>\n> ## Log\n>\n> Went well.\n\n## Recap\n\nHi\n",
    );
  });

  it("keeps CRLF line endings", () => {
    const crlf = session2.replace(/\n/g, "\r\n");
    const out = appendToSection(crlf, "Log", ["Hi"]);
    expect(out).not.toMatch(/[^\r]\n/);
    expect(out).toContain("> Hi\r\n");
  });

  it("keeps a missing trailing newline missing", () => {
    const out = appendToSection("# S\n\n> [!bts-gm]- GM notes\n> ## Log\n>\n> a", "Log", ["b"]);
    expect(out.endsWith("> b")).toBe(true);
  });
});

describe("setOpenSection", () => {
  it("replaces the Recap placeholder", () => {
    const out = setOpenSection(session2, "Recap", "They searched.");
    expect(out.endsWith("## Recap\n\nThey searched.\n")).toBe(true);
  });

  it("appends a paragraph to an existing recap, idempotently", () => {
    const once = setOpenSection(session1, "Recap", "Later, more happened.");
    expect(once).toContain("had not been forced.\n\nLater, more happened.\n");
    expect(setOpenSection(once, "Recap", "Later, more happened.")).toBe(once);
  });

  it("adds the heading when missing", () => {
    expect(setOpenSection("# S\n", "Recap", "Hi")).toBe("# S\n\n## Recap\n\nHi\n");
  });

  it("keeps CRLF", () => {
    const out = setOpenSection(session2.replace(/\n/g, "\r\n"), "Recap", "Hi");
    expect(out).not.toMatch(/[^\r]\n/);
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe("no-op body edits", () => {
  it("return every template-vault note byte-identical", () => {
    const files = walk("template-vault").filter((f) => f.endsWith(".md"));
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(appendToSection(text, "Log", [])).toBe(text);
      expect(appendToSection(text, "Log", ["", "  "])).toBe(text);
      expect(setOpenSection(text, "Recap", "")).toBe(text);
      expect(addSecrets(text, [])).toBe(text);
      expect(tickSecrets(text, [])).toBe(text);
    }
  });
});

const TEMPLATE_SESSION = readFileSync("template-vault/_templates/session.md", "utf8");

describe("readSection", () => {
  it("returns the unquoted lines of a callout section", () => {
    expect(readSection(session2, "Scenes")).toEqual([
      "- Search the toll house and find who was here.",
      "- A tense talk with the [[Ford Wardens]] about who pays for the damage.",
      "- Decide whether to press on or wait for the water to drop.",
    ]);
  });

  it("is empty for a missing section or callout", () => {
    expect(readSection(session2, "Nope")).toEqual([]);
    expect(readSection("# Note\n\n## Scenes\n- a\n", "Scenes")).toEqual([]);
  });
});

describe("readOpenSection", () => {
  it("reads Recap", () => {
    const lines = readOpenSection(session1, "Recap");
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => l.trim() !== "")).toBe(true);
  });

  it("is empty when the heading is missing", () => {
    expect(readOpenSection("# Note\n", "Recap")).toEqual([]);
  });
});

describe("appendToSection before", () => {
  it("inserts a missing heading before the named one", () => {
    const text = "> [!bts-gm]- GM notes\n> ## Scenes\n>\n> - one\n>\n> ## Log\n>\n> x\n";
    const out = appendToSection(text, "Strong start", ["Open on the door."], "Scenes");
    expect(out).toBe(
      "> [!bts-gm]- GM notes\n> ## Strong start\n>\n> Open on the door.\n>\n> ## Scenes\n>\n> - one\n>\n> ## Log\n>\n> x\n",
    );
  });

  it("falls back to the end of the callout when the named heading is absent", () => {
    const text = "> [!bts-gm]- GM notes\n> ## Log\n>\n> x\n";
    const out = appendToSection(text, "Strong start", ["Go."], "Scenes");
    expect(readSection(out, "Strong start")).toEqual(["Go."]);
  });
});

describe("appendToSection placeholders", () => {
  it("replaces a bullet placeholder", () => {
    const out = appendToSection(TEMPLATE_SESSION, "Scenes", ["- A real scene."]);
    expect(readSection(out, "Scenes")).toEqual(["- A real scene."]);
    expect(out).not.toContain("<Scene or beat.>");
  });
});

describe("addSecrets placeholders", () => {
  it("replaces the template placeholder secret", () => {
    const out = addSecrets(TEMPLATE_SESSION, [{ id: null, text: "The bridge is hollow." }]);
    expect(out).not.toContain("<A secret");
    expect(listSecrets(out).map((s) => s.text)).toEqual(["The bridge is hollow."]);
  });
});
