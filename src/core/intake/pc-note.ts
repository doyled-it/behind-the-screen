import { stringify } from "yaml";
import type { Campaign } from "../campaigns";
import type { IntakeCharacter } from "./types";

const ESCAPE = /[\\`*_[\]<>#|~$%{}=^!]/g;
const NAME_MAX = 80;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

// Characters with no visible glyph or that reorder text: NEL, soft hyphen, Arabic letter mark, Mongolian
// vowel separator, zero-width and directional marks and overrides, word joiner and invisible operators,
// directional isolates, and the byte order mark. They can spoof what the DM reads or make two file
// names look the same.
const INVISIBLE =
  /[\u0085\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

function flatten(text: string): string {
  return text.replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
}

/**
 * Make player text safe for one line of Markdown body: whitespace flattened, and every character
 * that could start a link, embed, tag, callout, comment, math, highlight, template or code fence
 * escaped with a backslash.
 */
export function escapeInline(text: string): string {
  return flatten(text).replace(ESCAPE, "\\$&");
}

/**
 * The PC note text. Frontmatter comes from the YAML serializer with every string double quoted;
 * body text is escaped one line per field. `campaignLink` is the `[[...]]` text.
 */
export function buildPcNote(c: IntakeCharacter, campaignLink: string): string {
  const frontmatter = stringify(
    {
      "bts-type": "pc",
      "bts-campaign": campaignLink,
      name: flatten(c.character),
      hp: c.hp,
      ac: c.ac,
      level: c.level,
      modifier: c.modifier,
      "bts-player": flatten(c.player),
      "bts-class": flatten(c.class),
      "bts-ancestry": flatten(c.species),
      "bts-status": "active",
    },
    { defaultStringType: "QUOTE_DOUBLE", defaultKeyType: "PLAIN", lineWidth: 0 },
  );
  const lines = [
    "---",
    frontmatter.trimEnd(),
    "---",
    "",
    `# ${escapeInline(c.character)}`,
    "",
    `- District: ${escapeInline(c.district)}`,
    `- Pronouns: ${escapeInline(c.pronouns)}`,
    `- Age: ${c.age}`,
    `- Background: ${escapeInline(c.background)}`,
    `- Bond to the world: ${escapeInline(c.bond)}`,
    `- Want: ${escapeInline(c.want)}`,
    "",
    "## Ties and hooks",
    "",
  ];
  const tie = escapeInline(c.connection);
  if (tie !== "") lines.push(`- ${tie}`, "");
  lines.push("## Notes", "");
  return lines.join("\n");
}

function safeName(name: string): string {
  let n = name
    // eslint-disable-next-line no-control-regex -- strips control characters on purpose
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(INVISIBLE, "")
    .replace(/[/\\:*?"<>|#^[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+/, "");
  n = n.slice(0, NAME_MAX).replace(/[.\s]+$/, "");
  if (n === "") return "Character";
  return RESERVED.test(n) ? `${n} pc` : n;
}

/**
 * `<campaign folder>/pcs/<safe name>.md`, with a ` 2`, ` 3` suffix while the path is in `taken`
 * (compared ignoring case). The name never leaves the `pcs` folder.
 */
export function pcNotePath(campaign: Campaign, name: string, taken: ReadonlySet<string>): string {
  const dir = campaign.folder === "" ? "pcs" : `${campaign.folder}/pcs`;
  const used = new Set([...taken].map((p) => p.toLowerCase()));
  const base = safeName(name);
  let path = `${dir}/${base}.md`;
  for (let i = 2; used.has(path.toLowerCase()); i++) path = `${dir}/${base} ${i}.md`;
  return path;
}

/** The wikilink to the campaign note: its base name when unique among Markdown paths, else the path. */
export function campaignLink(campaign: Campaign, allPaths: readonly string[]): string {
  const stem = (p: string) => p.replace(/\.md$/i, "");
  const base = (p: string) => stem(p.slice(p.lastIndexOf("/") + 1)).toLowerCase();
  const mine = base(campaign.path);
  const same = allPaths.filter((p) => p.toLowerCase().endsWith(".md") && base(p) === mine);
  const unique = same.every((p) => p === campaign.path);
  return `[[${unique ? stem(campaign.path.slice(campaign.path.lastIndexOf("/") + 1)) : stem(campaign.path)}]]`;
}
