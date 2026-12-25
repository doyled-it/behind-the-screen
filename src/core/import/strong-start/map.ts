import {
  asIsoDate,
  asNumber,
  asText,
  asWikilink,
  basename,
  readSecrets,
  readTextList,
  slugify,
} from "./coerce";
import type { ImportWarning } from "./types";

export interface MapInput {
  path: string;
  /** The note's whole parsed frontmatter. */
  frontmatter: Record<string, unknown>;
  /** The `lazyCampaign` object. */
  lazy: Record<string, unknown>;
  /** The resolved `"[[...]]"` link of the note's campaign; undefined for a campaign or a table with none. */
  campaignLink: string | undefined;
  campaignIdTaken: ReadonlySet<string>;
}

export interface Mapped {
  added: [string, unknown][];
  body: string;
  warnings: ImportWarning[];
  skip?: { reason: string; message: string };
}

const SIZE =
  /^\s*(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+([A-Za-z][A-Za-z' -]*?)\s*(?:\(([^)]+)\))?\s*$/i;

class Ctx {
  readonly added: [string, unknown][] = [];
  readonly warnings: ImportWarning[] = [];
  readonly fields: string[] = [];
  secrets = "";
  skip: Mapped["skip"];

  constructor(readonly input: MapInput) {}

  get lazy(): Record<string, unknown> {
    return this.input.lazy;
  }

  warn(code: string, message: string): void {
    this.warnings.push({ path: this.input.path, code, message });
  }

  /** A Strong Start field was present but could not be mapped. Absent is normal and silent. */
  bad(field: string, why: string): void {
    this.warn("bad-field", `lazyCampaign.${field} ${why}; not mapped.`);
  }

  /** Add a key unless the note already has it. */
  add(key: string, value: unknown): void {
    if (Object.prototype.hasOwnProperty.call(this.input.frontmatter, key)) {
      const existing = this.input.frontmatter[key];
      if (JSON.stringify(existing) !== JSON.stringify(value)) {
        this.warn("key-exists", `The note already has "${key}"; the existing value is kept.`);
      }
      return;
    }
    this.added.push([key, value]);
  }

  /** Add the mapped value of a status field, or warn when it has no mapping. */
  status(map: Record<string, string>): void {
    const raw = this.lazy.status;
    if (raw === undefined) return;
    const mapped = typeof raw === "string" ? map[raw.trim()] : undefined;
    if (mapped === undefined) this.bad("status", `has the unknown value ${JSON.stringify(raw)}`);
    else this.add("bts-status", mapped);
  }

  text(field: string, key: string): void {
    const raw = this.lazy[field];
    if (raw === undefined) return;
    const t = asText(raw);
    if (t === undefined) this.bad(field, "is not text");
    else this.add(key, t);
  }

  list(field: string, key: string): void {
    const items = readTextList(this.lazy[field]);
    if (items.length > 0) this.add(key, items);
  }

  /** A field with no standard key: written in the body list. */
  field(label: string, value: string | string[]): void {
    if (Array.isArray(value)) {
      if (value.length === 0) return;
      this.fields.push(`- ${label}:`);
      for (const v of value) this.fields.push(`  - ${v}`);
    } else if (value !== "") {
      this.fields.push(`- ${label}: ${value}`);
    }
  }

  body(): string {
    const sections: string[] = [];
    if (this.secrets !== "") sections.push(this.secrets);
    if (this.fields.length > 0)
      sections.push(["## Strong Start fields", "", ...this.fields].join("\n"));
    return sections.length === 0 ? "" : `${sections.join("\n\n")}\n`;
  }
}

function common(ctx: Ctx, type: string): void {
  ctx.add("bts-type", type);
  if (ctx.input.campaignLink !== undefined) ctx.add("bts-campaign", ctx.input.campaignLink);
}

/** Split into links (kept as keys) and ad-hoc names (kept in the body). */
function linksAndRest(items: string[]): { links: string[]; rest: string[] } {
  const links: string[] = [];
  const rest: string[] = [];
  for (const item of items) {
    const link = asWikilink(item);
    if (link === undefined) rest.push(item);
    else links.push(link);
  }
  return { links, rest };
}

function oneLine(text: string): string {
  return text.replace(/\s*\n\s*/g, " ").trim();
}

function mapCampaign(ctx: Ctx): void {
  const taken = new Set(ctx.input.campaignIdTaken);
  const declared = slugify((asText(ctx.lazy.id) ?? "").replace(/^c-/, ""));
  let id = declared;
  if (declared === "") {
    const base = slugify(basename(ctx.input.path)) || "campaign";
    id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    ctx.warn(
      "id-adjusted",
      `The campaign has no usable id; "${id}" was generated from the note name.`,
    );
  } else if (taken.has(declared)) {
    for (let n = 2; taken.has(id); n++) id = `${declared}-${n}`;
    ctx.warn("id-adjusted", `The campaign id "${declared}" is already used; "${id}" was written.`);
  }
  ctx.add("bts-type", "campaign");
  ctx.add("bts-id", id);
  ctx.add("bts-standard", 1);
  ctx.text("system", "bts-system");
  ctx.status({ active: "active", archived: "archived" });
}

function mapSession(ctx: Ctx): void {
  const lazy = ctx.lazy;
  let session = asNumber(lazy.session);
  if (session === undefined) {
    const digits = /(\d+)/.exec(basename(ctx.input.path))?.[1];
    if (digits !== undefined) session = Number(digits);
  }
  if (session === undefined) {
    ctx.skip = {
      reason: "no-session-number",
      message: "The session has no usable number in lazyCampaign.session or the file name.",
    };
    return;
  }
  common(ctx, "session");
  ctx.add("bts-session", session);
  ctx.status({ played: "played", prep: "prepped" });
  if (lazy.date !== undefined) {
    const played = asIsoDate(lazy.date);
    if (played === undefined) ctx.bad("date", "is not a calendar date");
    else ctx.add("bts-played", played);
  }
  ctx.list("stepsDone", "bts-steps-done");
  const npcs = linksAndRest(readTextList(lazy.npcs));
  const locations = linksAndRest(readTextList(lazy.locations));
  if (npcs.links.length > 0) ctx.add("bts-npcs", npcs.links);
  if (locations.links.length > 0) ctx.add("bts-locations", locations.links);
  ctx.field("npcs", npcs.rest);
  ctx.field("locations", locations.rest);
  ctx.field("monsters", readTextList(lazy.monsters));
  const lines = readSecrets(lazy.secrets)
    .filter((s) => !s.archived)
    .map((s) => {
      const text = oneLine(s.text) || "(no text)";
      const note = s.note === undefined ? "" : ` (revealed: ${oneLine(s.note)})`;
      return `> - [${s.revealed ? "x" : " "}] ${text}${note} ^${s.id}`;
    });
  if (lines.length > 0) ctx.secrets = ["> [!bts-gm] Secrets", ...lines].join("\n");
}

function mapSessionZero(ctx: Ctx): void {
  common(ctx, "session-zero");
  ctx.list("lines", "bts-lines");
  ctx.list("veils", "bts-veils");
  for (const id of readTextList(ctx.lazy.done)) ctx.fields.push(`- [x] ${id}`);
}

function mapPc(ctx: Ctx): void {
  common(ctx, "pc");
  ctx.text("player", "bts-player");
  ctx.text("role", "bts-role");
  if (ctx.lazy.level !== undefined) {
    const level = asNumber(ctx.lazy.level);
    if (level === undefined || !Number.isInteger(level) || level < 1 || level > 20) {
      ctx.bad("level", "is not a whole number from 1 to 20");
    } else {
      ctx.add("level", level);
    }
  }
}

function mapNpc(ctx: Ctx): void {
  common(ctx, "npc");
  ctx.text("role", "bts-role");
  if (ctx.lazy.location !== undefined) {
    const link = asWikilink(ctx.lazy.location);
    if (link !== undefined) ctx.add("bts-location", link);
    else {
      ctx.bad("location", "is not a link");
      const t = readTextList(ctx.lazy.location).join(", ");
      ctx.field("location", t);
    }
  }
  ctx.status({ alive: "alive", dead: "dead" });
}

function mapQuest(ctx: Ctx): void {
  common(ctx, "thread");
  ctx.add("bts-kind", "quest");
  ctx.status({ open: "open", done: "resolved" });
}

function number(ctx: Ctx, field: string, key: string): void {
  if (ctx.lazy[field] === undefined) return;
  const n = asNumber(ctx.lazy[field]);
  if (n === undefined) ctx.bad(field, "is not a number");
  else ctx.add(key, n);
}

function mapMonster(ctx: Ctx): void {
  const lazy = ctx.lazy;
  common(ctx, "creature");
  ctx.add("statblock", true);
  ctx.add("name", basename(ctx.input.path));
  if (lazy.cr !== undefined) {
    const raw = lazy.cr;
    if (typeof raw === "string" && /^\s*\d+\/\d+\s*$/.test(raw)) ctx.add("cr", raw.trim());
    else {
      const n = asNumber(raw);
      if (n === undefined) ctx.bad("cr", "is not a number or a fraction");
      else ctx.add("cr", n);
    }
  }
  number(ctx, "ac", "ac");
  number(ctx, "hp", "hp");
  let flavorParsed = false;
  const flavor = asText(lazy.flavor);
  const m = flavor === undefined ? null : SIZE.exec(flavor);
  if (m) {
    flavorParsed = true;
    const size = (m[1] ?? "").toLowerCase();
    ctx.add("size", size.charAt(0).toUpperCase() + size.slice(1));
    ctx.add("type", (m[2] ?? "").trim().toLowerCase());
    if (m[3] !== undefined && m[3].trim() !== "") ctx.add("subtype", m[3].trim());
  }
  for (const f of [
    "role",
    "dc",
    "profBonus",
    "attacks",
    "damagePerAttack",
    "damageDice",
    "damageTypes",
  ]) {
    const t = readTextList(lazy[f]).join(", ");
    if (t !== "") ctx.field(f, t);
  }
  for (const f of ["abilities", "features"]) {
    const t = readTextList(lazy[f]).join(", ");
    if (t !== "") ctx.field(f, t);
  }
  const template = readTextList(lazy.template).join(", ");
  if (template !== "") ctx.field("template", template);
  if (!flavorParsed && flavor !== undefined) ctx.field("flavor", flavor);
}

function mapTable(ctx: Ctx): void {
  common(ctx, "table");
  if (ctx.lazy.tableId !== undefined) {
    const id = slugify(asText(ctx.lazy.tableId) ?? "");
    if (id !== "") ctx.add("bts-table-id", id);
    else ctx.bad("tableId", "is empty");
  }
}

/** Map one Strong Start note to the `bts-` keys and body sections the vault standard asks for. */
export function mapStrongStartNote(type: string, input: MapInput): Mapped {
  const ctx = new Ctx(input);
  switch (type) {
    case "campaign":
      mapCampaign(ctx);
      break;
    case "session":
      mapSession(ctx);
      break;
    case "session-zero":
      mapSessionZero(ctx);
      break;
    case "pc":
      mapPc(ctx);
      break;
    case "npc":
      mapNpc(ctx);
      break;
    case "location":
      common(ctx, "location");
      break;
    case "quest":
      mapQuest(ctx);
      break;
    case "monster":
      mapMonster(ctx);
      break;
    case "table":
      mapTable(ctx);
      break;
    default:
      ctx.skip = { reason: "unknown-type", message: `Unknown Strong Start type "${type}".` };
  }
  const mapped: Mapped = { added: ctx.added, body: ctx.body(), warnings: ctx.warnings };
  if (ctx.skip) {
    return { added: [], body: "", warnings: ctx.warnings, skip: ctx.skip };
  }
  return mapped;
}
