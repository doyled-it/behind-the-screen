import { findCampaigns, resolveCampaign, type Campaign } from "../campaigns";
import { FRONTMATTER_BLOCK, parseNote, type ParsedNote } from "../frontmatter";
import { indexFromSources, isIndexablePath, type NoteEntry } from "../note-index";
import type { VaultAdapter } from "../vault-adapter";
import { BUNDLE_TYPES, hasSpoofingCharacter, isSafeText, pickFrontmatter } from "./allowlist";
import { cleanup, rewriteLinks, selfCheck, type LinkContext, type LinkTarget } from "./links";
import type { ExcludedNote, ExportReport, IncludedNote } from "./report";
import { commentMarkersClean, sanitizeBody } from "./strip";
import {
  BUNDLE_FORMAT,
  BUNDLE_VERSION,
  PUBLISH_KEY,
  type Bundle,
  type BundleNote,
  type FrontmatterValue,
} from "./types";

export { formatReport } from "./report";
export type { ExcludeReason, ExcludedNote, ExportReport, IncludedNote, Refusal } from "./report";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Keys every exported note drops by design, so the report does not list them as news. */
const STRUCTURAL_KEYS: ReadonlySet<string> = new Set([
  "bts-type",
  "bts-campaign",
  "bts-visibility",
]);
const BATCH = 64;

/** The file name of a bundle. */
export function bundleFileName(bundle: Bundle): string {
  return `${bundle.campaign.id}.bundle.json`;
}

/** The bundle as the bytes that are saved: two-space JSON and one trailing newline. */
export function serializeBundle(bundle: Bundle): string {
  return JSON.stringify(bundle, null, 2) + "\n";
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function titleOf(path: string): string {
  const name = basename(path);
  return name.toLowerCase().endsWith(".md") ? name.slice(0, -3) : name;
}

function slugify(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug === "" ? "note" : slug;
}

/** Code-unit comparison, so the order never depends on the locale. */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The opt-in rule: the campaign note says `bts-publish: true` as a plain YAML boolean. The parsed
 * value must be `true` and the source line must read exactly `true` (a trailing comment is fine),
 * so `yes`, `True`, `"true"` and `1` never count even though a YAML 1.1 reader accepts some.
 */
function isOptedIn(text: string, frontmatter: Record<string, unknown>): boolean {
  if (frontmatter[PUBLISH_KEY] !== true) return false;
  const block = FRONTMATTER_BLOCK.exec(text)?.[1];
  if (block === undefined) return false;
  return /^bts-publish:[ \t]*true[ \t]*(?:#.*)?$/m.test(block.replace(/\r/g, ""));
}

function advisory(value: string | undefined): string | undefined {
  if (value === undefined || !isSafeText(value) || selfCheck(value) !== null) return undefined;
  return value;
}

interface Source {
  text: string;
  parsed: ParsedNote;
}

interface Candidate {
  path: string;
  type: string;
  title: string;
  frontmatter: Record<string, unknown>;
  body: string;
  session: number;
}

interface Rendered {
  candidate: Candidate;
  slug: string;
  note: BundleNote;
  included: IncludedNote;
}

function typeRank(type: string): number {
  const i = BUNDLE_TYPES.indexOf(type);
  return i < 0 ? BUNDLE_TYPES.length : i;
}

function compareCandidates(a: Candidate, b: Candidate): number {
  return (
    typeRank(a.type) - typeRank(b.type) ||
    a.session - b.session ||
    compare(a.title, b.title) ||
    compare(a.path, b.path)
  );
}

function assignSlugs(candidates: readonly Candidate[]): Map<string, string> {
  const used = new Set<string>();
  const slugs = new Map<string, string>();
  for (const c of [...candidates].sort(compareCandidates)) {
    const base = slugify(c.title);
    let slug = base;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
    used.add(slug);
    slugs.set(c.path, slug);
  }
  return slugs;
}

/**
 * Link resolution as the design spec words it: a path-form target matches a full vault path, a
 * bare name matches a file name, several notes with one name resolve inside the campaign's own
 * folder or not at all, and only an exported note can be the answer.
 */
function makeResolver(
  allMarkdown: readonly string[],
  campaign: Campaign,
  exported: ReadonlyMap<string, LinkTarget>,
): LinkContext["resolve"] {
  const byPath = new Map<string, string>();
  const byName = new Map<string, string[]>();
  for (const path of allMarkdown) {
    const noExt = path.slice(0, -3).toLowerCase();
    byPath.set(noExt, path);
    const name = noExt.slice(noExt.lastIndexOf("/") + 1);
    byName.set(name, [...(byName.get(name) ?? []), path]);
  }
  const inFolder = (path: string): boolean =>
    campaign.folder === "" || path.startsWith(`${campaign.folder}/`);
  return (target) => {
    const key = target
      .trim()
      .replace(/\\/g, "/")
      .replace(/^\.?\/+/, "")
      .replace(/\.md$/i, "")
      .toLowerCase();
    if (key === "") return null;
    let winner: string | undefined;
    if (key.includes("/")) {
      winner = byPath.get(key);
    } else {
      const hits = byName.get(key) ?? [];
      if (hits.length === 1) winner = hits[0];
      else {
        const own = hits.filter(inFolder);
        if (own.length === 1) winner = own[0];
      }
    }
    return winner === undefined ? null : (exported.get(winner) ?? null);
  };
}

function render(
  candidate: Candidate,
  slug: string,
  resolve: LinkContext["resolve"],
): Rendered | null {
  let stripped: ReturnType<typeof sanitizeBody>;
  try {
    stripped = sanitizeBody(candidate.body);
  } catch {
    // Never let one note stop the export. The note is left out and the report names it.
    return null;
  }
  const linked = rewriteLinks(stripped.text, { sourcePath: candidate.path, resolve });
  const markdown = cleanup(linked.text);
  if (selfCheck(markdown) !== null || selfCheck(candidate.title) !== null) return null;
  if (!isSafeText(candidate.title) || hasSpoofingCharacter(markdown)) return null;

  const picked = pickFrontmatter(candidate.type, candidate.frontmatter);
  const frontmatter: Record<string, FrontmatterValue> = {};
  const dropped = new Set(picked.dropped);
  for (const [key, value] of Object.entries(picked.values)) {
    if (typeof value === "string" && selfCheck(value) !== null) dropped.add(key);
    else frontmatter[key] = value;
  }
  return {
    candidate,
    slug,
    note: { slug, type: candidate.type, title: candidate.title, frontmatter, markdown },
    included: {
      path: candidate.path,
      title: candidate.title,
      slug,
      type: candidate.type,
      counts: { ...stripped.counts, ...linked.counts },
      droppedKeys: [...dropped].filter((key) => !STRUCTURAL_KEYS.has(key)).sort(),
    },
  };
}

async function readAll(
  vault: VaultAdapter,
  paths: readonly string[],
): Promise<Map<string, Source>> {
  const sources = new Map<string, Source>();
  for (let i = 0; i < paths.length; i += BATCH) {
    const batch = paths.slice(i, i + BATCH);
    const read = await Promise.all(
      batch.map(async (path) => {
        const text = await vault.read(path);
        return { path, source: { text, parsed: parseNote(text) } };
      }),
    );
    for (const { path, source } of read) sources.set(path, source);
  }
  return sources;
}

function refused(
  campaign: Campaign | undefined,
  refusal: NonNullable<ExportReport["refusal"]>,
): { bundle: null; report: ExportReport } {
  return {
    bundle: null,
    report: {
      campaignName: campaign?.name ?? "",
      campaignId: campaign?.id ?? "",
      refusal,
      included: [],
      excluded: [],
    },
  };
}

/**
 * Export one campaign. Nothing leaves unless the campaign note opts in with `bts-publish: true`
 * and a note says `bts-visibility: players` exactly. Every refusal returns no bundle. The report
 * names the notes that were left out and counts what was removed; it never repeats removed text.
 */
export async function buildExport(
  vault: VaultAdapter,
  campaignPath: string,
): Promise<{ bundle: Bundle | null; report: ExportReport }> {
  const allFiles = await vault.listFiles();
  const paths = allFiles.filter(isIndexablePath).sort();
  const sources = await readAll(vault, paths);

  const index: NoteEntry[] = indexFromSources(
    paths.map((path) => ({ path, frontmatter: sources.get(path)?.parsed.frontmatter })),
  );
  const campaigns = findCampaigns(index);
  const campaign = campaigns.find((c) => c.path === campaignPath);
  const campaignSource = sources.get(campaignPath);
  if (!campaign || !campaignSource?.parsed.frontmatter) return refused(undefined, "no-campaign");
  if (!isOptedIn(campaignSource.text, campaignSource.parsed.frontmatter)) {
    return refused(campaign, "not-opted-in");
  }
  if (campaign.missingId || !SLUG.test(campaign.id)) return refused(campaign, "missing-id");
  if (campaign.duplicateId) return refused(campaign, "duplicate-id");
  if (!isSafeText(campaign.name) || selfCheck(campaign.name) !== null) {
    return refused(campaign, "unsafe-name");
  }

  const inFolder = (path: string): boolean =>
    campaign.folder === "" || path.startsWith(`${campaign.folder}/`);
  const excluded: ExcludedNote[] = [];
  const candidates: Candidate[] = [];

  for (const path of paths) {
    const source = sources.get(path);
    if (!source) continue;
    const { text, parsed } = source;
    if (parsed.parseError !== undefined || text.startsWith("\uFEFF")) {
      if (inFolder(path)) excluded.push({ path, reason: "frontmatter-error" });
      continue;
    }
    const frontmatter = parsed.frontmatter;
    if (frontmatter === null) {
      if (inFolder(path)) excluded.push({ path, reason: "unknown-type" });
      continue;
    }
    const resolution = resolveCampaign({ path, frontmatter }, campaigns);
    if (resolution === null || resolution.via === "only-campaign") {
      // The "only campaign in the vault" fallback never counts for publishing.
      if (typeof frontmatter["bts-type"] === "string") {
        excluded.push({ path, reason: "not-tied-to-campaign" });
      }
      continue;
    }
    if (resolution.campaign.path !== campaign.path) continue;

    const type = frontmatter["bts-type"];
    if (typeof type !== "string" || (!BUNDLE_TYPES.includes(type) && type !== "session-zero")) {
      excluded.push({ path, reason: "unknown-type" });
    } else if (type === "session-zero") {
      excluded.push({ path, reason: "session-zero" });
    } else if (frontmatter["bts-visibility"] !== "players") {
      excluded.push({ path, reason: "private" });
    } else if (!commentMarkersClean(parsed.body)) {
      // The `%%` markers are ambiguous or unpaired. Fail closed: the note stays out whole.
      excluded.push({ path, reason: "unclean-comment-markers" });
    } else {
      const session = frontmatter["bts-session"];
      candidates.push({
        path,
        type,
        title: titleOf(path),
        frontmatter,
        body: parsed.body,
        session: typeof session === "number" && Number.isFinite(session) ? session : Infinity,
      });
    }
  }

  // A note that fails its self-check leaves the set, and links to it must go too, so render
  // again until every remaining note passes.
  const markdownFiles = allFiles.filter(
    (p) => p.toLowerCase().endsWith(".md") && !p.split("/").some((s) => s.startsWith(".")),
  );
  let active = candidates;
  let rendered: Rendered[] = [];
  for (;;) {
    const slugs = assignSlugs(active);
    const exported = new Map<string, LinkTarget>();
    for (const c of active) {
      exported.set(c.path, { slug: slugs.get(c.path) ?? "note", title: c.title });
    }
    const resolve = makeResolver(markdownFiles, campaign, exported);
    const failed: Candidate[] = [];
    rendered = [];
    for (const c of active) {
      const result = render(c, slugs.get(c.path) ?? "note", resolve);
      if (result) rendered.push(result);
      else failed.push(c);
    }
    if (failed.length === 0) break;
    for (const c of failed) excluded.push({ path: c.path, reason: "failed-self-check" });
    active = active.filter((c) => !failed.includes(c));
  }
  rendered.sort((a, b) => compareCandidates(a.candidate, b.candidate));

  const system = advisory(campaign.system);
  const status = advisory(campaign.status);
  const bundle: Bundle = {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    campaign: {
      id: campaign.id,
      name: campaign.name,
      ...(system === undefined ? {} : { system }),
      ...(status === undefined ? {} : { status }),
    },
    home: rendered.find((r) => r.candidate.path === campaign.path)?.slug ?? null,
    notes: rendered.map((r) => r.note),
  };
  return {
    bundle,
    report: {
      campaignName: campaign.name,
      campaignId: campaign.id,
      included: rendered.map((r) => r.included),
      excluded: excluded.sort((a, b) => compare(a.path, b.path)),
    },
  };
}
