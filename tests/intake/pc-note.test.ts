import { describe, expect, it } from "vitest";
import type { Campaign } from "../../src/core/campaigns";
import { parseNote } from "../../src/core/frontmatter";
import { buildPcNote, campaignLink, escapeInline, pcNotePath } from "../../src/core/intake/pc-note";
import { parsePayload } from "../../src/core/intake/payload";
import type { IntakeCharacter } from "../../src/core/intake/types";
import { validateNote } from "../../src/core/validator";
import { vector } from "./helpers";

const parsed = parsePayload(vector.record.payload);
if (!parsed.ok) throw new Error("fixture payload");
const wren: IntakeCharacter = parsed.value;

const campaign: Campaign = {
  id: "the-dungeon-games",
  name: "The Dungeon Games",
  path: "campaigns/dungeon/The Dungeon Games.md",
  folder: "campaigns/dungeon",
};

const KEYS = [
  "bts-type",
  "bts-campaign",
  "name",
  "hp",
  "ac",
  "level",
  "modifier",
  "bts-player",
  "bts-class",
  "bts-ancestry",
  "bts-status",
];

const HOSTILE = [
  "x\n---\nbts-type: npc",
  "[[Secret]]",
  "![[Secret]]",
  "#tag",
  "```js\nboom\n```",
  "<% tp.system.prompt() %>",
  "{{x}}",
  "%%hidden%%",
  "$$x$$",
  "==x==",
  "> [!note]",
  "^block",
  "a".repeat(78),
  "yes",
  "null",
  "2026-12-19",
  'say "hi" \\ back\\slash',
];

const link = "[[The Dungeon Games]]";
const ESCAPED = /[\\`*_[\]<>#|~$%{}=^!]/;

/** Body text with the plugin's own markup (headings) and escaped pairs removed. */
const bare = (body: string) => body.replace(/^#{1,2} /gm, "").replace(/\\./g, "");

describe("buildPcNote", () => {
  it("builds the fixture character with exactly the schema keys and no issues", () => {
    const note = buildPcNote(wren, link);
    const { frontmatter, body } = parseNote(note);
    expect(frontmatter && Object.keys(frontmatter)).toEqual(KEYS);
    expect(frontmatter).toMatchObject({
      "bts-type": "pc",
      "bts-campaign": link,
      name: "Wren Ash",
      hp: 12,
      ac: 16,
      level: 1,
      modifier: 2,
      "bts-player": "Sam Example",
      "bts-class": "Fighter",
      "bts-ancestry": "Human",
      "bts-status": "active",
    });
    expect(body).toContain("# Wren Ash");
    expect(body).toContain("## Ties and hooks");
    expect(body).toContain("## Notes");
    expect(validateNote("campaigns/dungeon/pcs/Wren Ash.md", note).issues).toEqual([]);
  });

  it("omits the connection line when there is none, and adds it when present", () => {
    expect(buildPcNote(wren, link)).not.toMatch(/Connection/);
    const withTie = buildPcNote({ ...wren, connection: "Knows Tamsin" }, link);
    expect(withTie).toContain("Knows Tamsin");
  });

  const fields: (keyof IntakeCharacter)[] = [
    "character",
    "player",
    "class",
    "species",
    "district",
    "pronouns",
    "background",
    "bond",
    "want",
    "connection",
  ];
  const benignLines = parseNote(buildPcNote({ ...wren, connection: "ok" }, link)).body.split(
    "\n",
  ).length;

  for (const text of HOSTILE) {
    for (const field of fields) {
      it(`keeps structure for ${JSON.stringify(text.slice(0, 20))} in ${field}`, () => {
        const note = buildPcNote({ ...wren, connection: "ok", [field]: text }, link);
        const { frontmatter, body, parseError } = parseNote(note);
        expect(parseError).toBeUndefined();
        expect(frontmatter && Object.keys(frontmatter)).toEqual(KEYS);
        const flat = text.replace(/\s+/g, " ").trim();
        const key = {
          character: "name",
          player: "bts-player",
          class: "bts-class",
          species: "bts-ancestry",
        }[field as string];
        if (key) expect(frontmatter?.[key]).toBe(text.replace(/\s+/g, " ").trim());
        expect(body.split("\n")).toHaveLength(benignLines);
        expect(bare(body)).not.toMatch(ESCAPED);
        expect(body).not.toMatch(/(^|[^\\])\[\[/);
        expect(body).not.toMatch(/(^|[^\\])!\[\[/);
        expect(body).not.toMatch(/(^|[^\\])```/);
        expect(body).not.toContain("<%");
        expect(flat.length).toBeGreaterThan(0);
        expect(validateNote("campaigns/dungeon/pcs/x.md", note).issues).toEqual([]);
      });
    }
  }

  it("keeps newlines in a hostile name out of the YAML structure even when not pre-flattened", () => {
    const note = buildPcNote(
      { ...wren, character: "A\nbts-type: npc", player: "B\n---\nx: 1" },
      link,
    );
    const { frontmatter } = parseNote(note);
    expect(frontmatter?.["bts-type"]).toBe("pc");
    expect(frontmatter?.["name"]).toBe("A bts-type: npc");
  });
});

describe("escapeInline", () => {
  it("escapes the full set and flattens whitespace", () => {
    expect(escapeInline("a\\`*_[]<>#|~$%{}=^!b")).toBe(
      "a\\\\\\`\\*\\_\\[\\]\\<\\>\\#\\|\\~\\$\\%\\{\\}\\=\\^\\!b",
    );
    expect(escapeInline("a\n\n b")).toBe("a b");
  });
});

describe("invisible and directional characters", () => {
  const hostile = "Ev\u202Eil\u200B\u200D\u2066\u0085Name\uFEFF\u00AD\u2060";

  it("are removed from body text and frontmatter", () => {
    expect(escapeInline(hostile)).toBe("EvilName");
    const note = buildPcNote(
      { ...wren, character: hostile, player: hostile, class: hostile },
      link,
    );
    expect(note).not.toMatch(/[\u202A-\u202E\u2066-\u2069\u200B-\u200F\u0085\uFEFF\u00AD\u2060]/);
    expect(parseNote(note).frontmatter).toMatchObject({
      name: "EvilName",
      "bts-player": "EvilName",
    });
  });

  it("are removed from file names", () => {
    expect(pcNotePath(campaign, hostile, new Set())).toBe("campaigns/dungeon/pcs/EvilName.md");
  });
});

describe("pcNotePath", () => {
  const none = new Set<string>();
  const inside = (p: string) => {
    expect(p.startsWith("campaigns/dungeon/pcs/")).toBe(true);
    const rest = p.slice("campaigns/dungeon/pcs/".length);
    expect(rest).not.toContain("/");
    expect(rest).not.toContain("\\");
    expect(rest.split("/")).not.toContain("..");
    expect(rest.startsWith(".")).toBe(false);
    expect(rest.endsWith(".md")).toBe(true);
    expect(rest.length).toBeGreaterThan(3);
    expect(rest.length).toBeLessThanOrEqual(83);
    // eslint-disable-next-line no-control-regex -- strips control characters on purpose
    expect(rest).not.toMatch(/[\x00-\x1f:*?"<>|#^[\]]/);
  };

  it("makes a plain name", () => {
    expect(pcNotePath(campaign, "Wren Ash", none)).toBe("campaigns/dungeon/pcs/Wren Ash.md");
  });

  it("stays inside pcs for hostile names", () => {
    const names = [
      "../../x",
      "..\\..\\x",
      ".hidden",
      "a/b",
      "a\\b",
      "CON",
      "con",
      "NUL.txt",
      "COM1",
      "LPT9",
      "   ",
      "",
      "x".repeat(500),
      'a:b*c?d"e<f>g|h#i^j[k]l',
      "\u0000bad\u001fname",
      "...",
      "../..",
      "name.",
      " name ",
    ];
    for (const n of names) inside(pcNotePath(campaign, n, none));
    expect(pcNotePath(campaign, "../../x", none)).toBe("campaigns/dungeon/pcs/x.md");
    expect(pcNotePath(campaign, "", none)).toBe("campaigns/dungeon/pcs/Character.md");
    expect(pcNotePath(campaign, "a/b", none)).toBe("campaigns/dungeon/pcs/ab.md");
  });

  it("adds a numeric suffix when the path is taken, ignoring case", () => {
    const taken = new Set([
      "campaigns/dungeon/pcs/Wren Ash.md",
      "campaigns/dungeon/pcs/wren ash 2.md",
    ]);
    expect(pcNotePath(campaign, "Wren Ash", taken)).toBe("campaigns/dungeon/pcs/Wren Ash 3.md");
  });

  it("works for a campaign at the vault root", () => {
    const root = { ...campaign, folder: "", path: "Campaign.md" };
    expect(pcNotePath(root, "Wren", none)).toBe("pcs/Wren.md");
  });
});

describe("campaignLink", () => {
  it("uses the base name when unique and the path when not", () => {
    expect(campaignLink(campaign, [campaign.path, "other/Note.md"])).toBe("[[The Dungeon Games]]");
    expect(campaignLink(campaign, [campaign.path, "x/The Dungeon Games.md"])).toBe(
      "[[campaigns/dungeon/The Dungeon Games]]",
    );
  });
});
