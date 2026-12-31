import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  cleanCreatureName,
  encounterBlock,
  encounterNote,
} from "../../src/core/pre-session/encounter-block";
import { parseNote } from "../../src/core/frontmatter";
import { validateNote } from "../../src/core/validator";

function body(block: string): unknown {
  const m = /```encounter\r?\n([\s\S]*?)\r?\n```/.exec(block);
  return parse(m?.[1] ?? "");
}

describe("cleanCreatureName", () => {
  it("turns commas and line breaks into spaces and trims", () => {
    expect(cleanCreatureName("  Goblin,\nBoss ")).toBe("Goblin Boss");
  });
});

describe("encounterBlock", () => {
  it("writes a block that parses to name and creatures", () => {
    const block = encounterBlock("Ambush", [
      { name: "Road Bandit", count: 4 },
      { name: "Marsh Hound", count: 1 },
    ]);
    expect(body(block)).toEqual({
      name: "Ambush",
      creatures: [{ "4": "Road Bandit" }, { "1": "Marsh Hound" }],
    });
  });

  it('keeps `Goblin, Boss: "Skab"` as one creature', () => {
    const parsed = body(encounterBlock("Fight", [{ name: 'Goblin, Boss: "Skab"', count: 2 }])) as {
      creatures: Record<string, string>[];
    };
    expect(parsed.creatures).toHaveLength(1);
    expect(Object.keys(parsed.creatures[0] ?? {})).toEqual(["2"]);
    expect(Object.values(parsed.creatures[0] ?? {})[0]).toBe('Goblin Boss: "Skab"');
  });

  it("quotes an encounter name YAML would misread", () => {
    const parsed = body(encounterBlock("Trouble: at the ford", [])) as { name: string };
    expect(parsed.name).toBe("Trouble: at the ford");
  });
});

describe("encounterNote", () => {
  const opts = {
    campaignLink: "[[The Salt Road]]",
    sessionLink: "[[Session 2]]",
    name: "Bridge Fight",
    creatures: [{ name: "Road Bandit", count: 3 }],
  };

  it("passes validateNote with no issues", () => {
    const text = encounterNote({ ...opts, difficulty: "moderate", xp: 300, partyLevel: 3 });
    expect(validateNote("encounters/Bridge Fight.md", text).issues).toEqual([]);
    const fm = parseNote(text).frontmatter ?? {};
    expect(fm["bts-type"]).toBe("encounter");
    expect(fm["bts-xp"]).toBe(300);
    expect(text).toContain("# Bridge Fight");
  });

  it("leaves out keys that are not set", () => {
    const text = encounterNote(opts);
    expect(text).not.toContain("bts-xp");
    expect(text).not.toContain("bts-difficulty");
  });
});
