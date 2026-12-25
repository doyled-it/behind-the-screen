import { findCampaigns, resolveCampaign, type Campaign } from "../../campaigns";
import { parseNote } from "../../frontmatter";
import { isIndexablePath, type NoteEntry } from "../../note-index";
import { validateNote } from "../../validator";
import type { VaultAdapter } from "../../vault-adapter";
import { asText, asWikilink, isRecord } from "./coerce";
import { patchNote } from "./emit";
import { mapStrongStartNote, type Mapped } from "./map";
import { STRONG_START_TYPES, type ImportPlan, type ImportWarning, type PlannedNote } from "./types";

const BATCH = 64;
const BOM = "\uFEFF";

interface Source {
  path: string;
  text: string;
  frontmatter: Record<string, unknown>;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => sameValue(v, b[i]))
    );
  }
  if (isRecord(a) && isRecord(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => k in b && sameValue(a[k], b[k]));
  }
  return a === b;
}

function ssTypeOf(frontmatter: Record<string, unknown>): string {
  const lazy = frontmatter.lazyCampaign;
  return isRecord(lazy) && typeof lazy.type === "string" ? lazy.type : "";
}

function isKnownType(type: string): boolean {
  return (STRONG_START_TYPES as readonly string[]).includes(type);
}

function skipped(
  note: Source,
  ssType: string,
  reason: string,
  warnings: ImportWarning[],
): PlannedNote {
  return {
    path: note.path,
    ssType,
    action: "skip",
    reason,
    added: [],
    bodyAdded: "",
    warnings,
    before: note.text,
    after: note.text,
  };
}

async function readSources(vault: VaultAdapter): Promise<{ sources: Source[]; ignored: number }> {
  const paths = (await vault.listFiles()).filter(isIndexablePath).sort();
  const sources: Source[] = [];
  let ignored = 0;
  for (let i = 0; i < paths.length; i += BATCH) {
    const batch = paths.slice(i, i + BATCH);
    const read = await Promise.all(
      batch.map(async (path) => {
        const text = await vault.read(path);
        // A leading byte order mark hides the frontmatter from the reader; look past it so the
        // note is reported as skipped instead of silently ignored.
        const parsed = parseNote(text.startsWith(BOM) ? text.slice(1) : text);
        return { path, text, frontmatter: parsed.frontmatter };
      }),
    );
    for (const r of read) {
      if (r.frontmatter !== null && "lazyCampaign" in r.frontmatter) {
        sources.push({ path: r.path, text: r.text, frontmatter: r.frontmatter });
      } else if (r.frontmatter !== null && r.frontmatter["bts-type"] === "campaign") {
        sources.push({ path: r.path, text: r.text, frontmatter: r.frontmatter });
        ignored++;
      } else {
        ignored++;
      }
    }
  }
  return { sources, ignored };
}

function stripMd(path: string): string {
  return path.replace(/\.md$/i, "");
}

/** Plan the import of every Strong Start note in the vault. Reads only; never writes. */
export async function planStrongStartImport(vault: VaultAdapter): Promise<ImportPlan> {
  // `sources` also holds standard campaign notes without lazyCampaign: context for resolution only.
  const { sources, ignored } = await readSources(vault);
  const ssNotes = sources.filter((s) => "lazyCampaign" in s.frontmatter);

  // Campaign ids first, in path order, so that every note resolves against the final ids.
  const taken = new Set<string>();
  const entries: NoteEntry[] = [];
  for (const s of sources) {
    if (s.frontmatter["bts-type"] === "campaign") {
      entries.push({ path: s.path, frontmatter: s.frontmatter });
      const id = asText(s.frontmatter["bts-id"]);
      if (id !== undefined) taken.add(id);
    }
  }
  const campaignMaps = new Map<string, Mapped>();
  for (const s of ssNotes) {
    const lazy = s.frontmatter.lazyCampaign;
    if (s.frontmatter["bts-type"] !== undefined || !isRecord(lazy) || lazy.type !== "campaign") {
      continue;
    }
    const mapped = mapStrongStartNote("campaign", {
      path: s.path,
      frontmatter: s.frontmatter,
      lazy,
      campaignLink: undefined,
      campaignIdTaken: taken,
    });
    campaignMaps.set(s.path, mapped);
    const id = asText(mapped.added.find(([k]) => k === "bts-id")?.[1]);
    if (id !== undefined) {
      taken.add(id);
      entries.push({ path: s.path, frontmatter: { "bts-type": "campaign", "bts-id": id } });
    }
  }
  const campaigns = findCampaigns(entries);
  const nameCount = new Map<string, number>();
  for (const c of campaigns) {
    const key = c.name.toLowerCase();
    nameCount.set(key, (nameCount.get(key) ?? 0) + 1);
  }
  const linkFor = (c: Campaign): string =>
    (nameCount.get(c.name.toLowerCase()) ?? 0) > 1 ? `[[${stripMd(c.path)}]]` : `[[${c.name}]]`;

  const notes: PlannedNote[] = [];
  for (const s of ssNotes) {
    notes.push(planOne(s, campaigns, linkFor, campaignMaps.get(s.path), taken));
  }
  return { notes, ignored };
}

function planOne(
  note: Source,
  campaigns: readonly Campaign[],
  linkFor: (c: Campaign) => string,
  precomputed: Mapped | undefined,
  taken: ReadonlySet<string>,
): PlannedNote {
  const fm = note.frontmatter;
  const ssType = ssTypeOf(fm);
  const warnings: ImportWarning[] = [];
  const warn = (code: string, message: string): void => {
    warnings.push({ path: note.path, code, message });
  };

  if (fm["bts-type"] !== undefined) return skipped(note, ssType, "already-standard", warnings);
  if (note.text.startsWith(BOM)) {
    warn(
      "byte-order-mark",
      "The note starts with a byte order mark, so it cannot be patched safely; remove the mark and run the import again.",
    );
    return skipped(note, ssType, "byte-order-mark", warnings);
  }
  const lazy = fm.lazyCampaign;
  if (!isRecord(lazy) || !isKnownType(ssType)) {
    warn(
      "unknown-type",
      "lazyCampaign.type is missing or not a Strong Start type; the note is left alone.",
    );
    return skipped(note, ssType, "unknown-type", warnings);
  }

  let campaignLink: string | undefined;
  if (ssType !== "campaign") {
    const link = asWikilink(lazy.campaign);
    const resolved = resolveCampaign(
      { path: note.path, frontmatter: link === undefined ? {} : { "bts-campaign": link } },
      campaigns,
    );
    if (resolved) {
      if (resolved.via === "bts-campaign" && link !== undefined) campaignLink = link;
      else {
        campaignLink = linkFor(resolved.campaign);
        if (link !== undefined) {
          warn(
            "campaign-fallback",
            `The campaign link ${link} did not resolve; ${campaignLink} was used (${resolved.via}).`,
          );
        }
      }
    } else if (ssType !== "table") {
      warn("no-campaign", "No campaign resolves for this note.");
      return skipped(note, ssType, "no-campaign", warnings);
    }
  }

  const mapped =
    precomputed ??
    mapStrongStartNote(ssType, {
      path: note.path,
      frontmatter: fm,
      lazy,
      campaignLink,
      campaignIdTaken: taken,
    });
  warnings.push(...mapped.warnings);
  if (mapped.skip) {
    warn(mapped.skip.reason, mapped.skip.message);
    return skipped(note, ssType, mapped.skip.reason, warnings);
  }

  const after = patchNote(note.text, mapped.added, mapped.body);
  if (after === null) {
    warn("unsafe-edit", "The frontmatter could not be patched safely.");
    return skipped(note, ssType, "unsafe-edit", warnings);
  }
  const reparsed = parseNote(after).frontmatter;
  const changed = Object.keys(fm).find((k) => reparsed === null || !sameValue(reparsed[k], fm[k]));
  if (reparsed === null || changed !== undefined) {
    warn("unsafe-edit", `The edit would change the existing key "${changed ?? "(frontmatter)"}".`);
    return skipped(note, ssType, "unsafe-edit", warnings);
  }
  const error = validateNote(note.path, after).issues.find((i) => i.severity === "error");
  if (error) {
    warn("would-not-validate", `The result would fail validation: ${error.message}`);
    return skipped(note, ssType, "would-not-validate", warnings);
  }

  return {
    path: note.path,
    ssType,
    action: "import",
    added: mapped.added,
    bodyAdded: mapped.body,
    warnings,
    before: note.text,
    after,
  };
}

export interface PlanSummary {
  toImport: number;
  skipped: number;
  warnings: number;
  byType: Record<string, number>;
  ignored: number;
}

export function summarizePlan(plan: ImportPlan): PlanSummary {
  const byType: Record<string, number> = {};
  let toImport = 0;
  let skippedCount = 0;
  let warnings = 0;
  for (const n of plan.notes) {
    warnings += n.warnings.length;
    if (n.action === "import") {
      toImport++;
      byType[n.ssType] = (byType[n.ssType] ?? 0) + 1;
    } else skippedCount++;
  }
  return { toImport, skipped: skippedCount, warnings, byType, ignored: plan.ignored };
}
