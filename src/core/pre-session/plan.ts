import { addSecrets, appendToSection } from "../edit/callout";
import type { ChangeSet } from "../edit/changes";
import { patchFrontmatter, type FmPatch } from "../edit/frontmatter-edit";
import { linkFor, linkName } from "../edit/links";
import { defined, Sheet } from "../edit/sheet";
import { parseNote } from "../frontmatter";
import type { CampaignContext, SessionRef } from "../post-session/context";
import { newNote, samePath, uniquePath, type NoteKind } from "../post-session/skeletons";
import type { VaultAdapter } from "../vault-adapter";
import { completedPrepSteps, type PrepDraft } from "./draft";
import { encounterNote } from "./encounter-block";
import { manualEncounterBuilder, type EncounterBuilder } from "./encounter-builder";

export interface PrepPlanOptions {
  /** Used only for `rate`. Defaults to `manualEncounterBuilder`. */
  builder?: EncounterBuilder;
}

interface Env {
  ctx: CampaignContext;
  draft: PrepDraft;
  sheet: Sheet;
  taken: Set<string>;
  paths: string[];
  session: SessionRef;
  sessionLink: string;
  campaignLink: string;
  builder: EncounterBuilder;
}

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
const lines = (items: string[]) => items.map((s) => s.trim()).filter((s) => s !== "");
const stringFm = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined);

function refLink(env: Env, value: string): string {
  if (/^\[\[.*\]\]$/.test(value)) return value;
  return env.paths.includes(value) ? linkFor(value, env.paths) : `[[${value}]]`;
}

/** Create a note, or link to the campaign note that already has that name (so replans are empty). */
function addNote(
  env: Env,
  type: NoteKind,
  folder: string,
  name: string,
  fields: Record<string, string>,
): string {
  const same = uniquePath(folder, name, new Set());
  const found = samePath(same, env.ctx.allPaths) ?? samePath(same, env.taken);
  if (found !== undefined) return linkFor(found, env.paths);
  const path = uniquePath(folder, name, env.taken);
  env.taken.add(path);
  env.paths.push(path);
  env.sheet.create(path, newNote(type, { ...fields, name: fileName(path) }, env.campaignLink));
  return linkFor(path, env.paths);
}

const patchSession = (env: Env, patch: FmPatch) =>
  env.sheet.edit(env.session.path, (t) => patchFrontmatter(t, patch));

async function planSessionText(env: Env): Promise<void> {
  const d = env.draft;
  await env.sheet.edit(env.session.path, (text) => {
    let t = text;
    if (d.scenes) {
      const beats = lines(d.scenes.add).map((s) => `- ${s.replace(/^(?:[-*]|\d+\.)\s+/, "")}`);
      if (beats.length > 0) t = appendToSection(t, "Scenes", beats, "Secrets and clues");
    }
    if (d.strongStart) {
      const start = d.strongStart.text.split(/\r?\n/).map((l) => l.trimEnd());
      if (start.some((l) => l !== "")) t = appendToSection(t, "Strong start", start, "Scenes");
    }
    if (d.secrets) {
      const add = lines(d.secrets.add).map((text) => ({ id: null, text }));
      if (add.length > 0) t = addSecrets(t, add);
    }
    return t;
  });
}

async function planPeople(env: Env): Promise<void> {
  const { threads, npcs, places } = env.draft;
  if (threads) {
    await patchSession(env, {
      addToList: { "bts-threads": threads.inPlay.map((p) => refLink(env, p)) },
    });
  }
  if (npcs) {
    const links = npcs.appear.map((p) => refLink(env, p));
    for (const a of npcs.added) {
      links.push(
        addNote(env, "npc", env.ctx.folders.npc, a.name, {
          "bts-role": a.role ?? "",
          "bts-status": a.status || "alive",
        }),
      );
    }
    await patchSession(env, { addToList: { "bts-npcs": links } });
  }
  if (places) {
    const links = places.appear.map((p) => refLink(env, p));
    for (const a of places.added) {
      links.push(
        addNote(env, "location", env.ctx.folders.location, a.name, {
          "bts-parent": a.parent ? refLink(env, a.parent) : "",
          "bts-kind": a.kind ?? "",
        }),
      );
    }
    await patchSession(env, { addToList: { "bts-locations": links } });
  }
}

/** The folder encounter notes live in: the most common `encounters` folder, else the default. */
export function encounterFolder(ctx: CampaignContext): string {
  const counts = new Map<string, number>();
  for (const p of ctx.allPaths) {
    const dir = p.slice(0, Math.max(0, p.lastIndexOf("/")));
    if (/(^|\/)encounters$/i.test(dir)) counts.set(dir, (counts.get(dir) ?? 0) + 1);
  }
  const best = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  const folder = ctx.campaign.folder;
  return best ?? `${folder === "" ? "" : `${folder}/`}encounters`;
}

function pointsAtSession(env: Env, value: unknown): boolean {
  const target = linkName(value)?.toLowerCase();
  return (
    target !== undefined &&
    (target === env.session.name.toLowerCase() ||
      target === env.session.path.replace(/\.md$/i, "").toLowerCase())
  );
}

async function planEncounters(env: Env): Promise<void> {
  const e = env.draft.encounters;
  if (!e) return;
  const links: string[] = [];
  for (const path of e.link) {
    links.push(refLink(env, path));
    await env.sheet.edit(path, (t) =>
      pointsAtSession(env, parseNote(t).frontmatter?.["bts-session"])
        ? t
        : patchFrontmatter(t, { set: { "bts-session": env.sessionLink } }),
    );
  }
  const folder = encounterFolder(env.ctx);
  for (const a of e.added) {
    const same = uniquePath(folder, a.name, new Set());
    // Only a note already in the campaign is linked. A name used earlier in this draft, or by a
    // note elsewhere in the vault, gets a numbered name below.
    const found = samePath(same, env.ctx.allPaths);
    if (found !== undefined) {
      links.push(linkFor(found, env.paths));
      if (a.creatures.length > 0 || (a.notes ?? "").trim() !== "") {
        env.sheet.notes.push(
          `"${a.name}" already exists, so it is linked and what you entered for it here is not written.`,
        );
      }
      continue;
    }
    const spec = { name: a.name, creatures: a.creatures, notes: a.notes, build: a.build };
    const rating = await env.builder.rate(spec, { campaign: env.ctx.campaign.name });
    if (rating) env.sheet.notes.push(...rating.warnings);
    const path = uniquePath(folder, a.name, env.taken);
    env.taken.add(path);
    env.paths.push(path);
    env.sheet.create(
      path,
      encounterNote({
        campaignLink: env.campaignLink,
        sessionLink: env.sessionLink,
        name: fileName(path),
        notes: rating?.body ?? a.notes,
        creatures: rating?.creatures ?? a.creatures,
        difficulty: a.difficulty ?? rating?.difficulty,
        xp: rating?.xp,
        partyLevel: rating?.partyLevel,
      }),
    );
    links.push(linkFor(path, env.paths));
  }
  await patchSession(env, { addToList: { "bts-encounters": links } });
}

function sessionRef(ctx: CampaignContext, path: string | null): SessionRef | null {
  if (path === null) return null;
  const known = ctx.sessions.find((s) => s.path === path);
  if (known) return known;
  const raw = Number(fileName(path).replace(/\D+/g, ""));
  return {
    path,
    name: fileName(path),
    fm: {},
    number: Number.isFinite(raw) ? raw : 0,
    status: undefined,
  };
}

/**
 * Turn the DM's answers into the notes to write. Pure apart from reading through `vault` and the
 * builder's `rate`. Idempotent: planning again after the change set is applied gives no changes.
 */
export async function buildPrepChangeSet(
  vault: VaultAdapter,
  ctx: CampaignContext,
  draft: PrepDraft,
  opts: PrepPlanOptions = {},
): Promise<ChangeSet> {
  const steps = completedPrepSteps(draft);
  const existing = sessionRef(ctx, draft.sessionPath);
  const label = `Pre-session: ${existing?.name ?? "new session"}`;
  if (steps.length === 0) return { label, changes: [], notes: [] };

  const files = await vault.listFiles();
  const sheet = new Sheet(vault);
  const taken = new Set(files);
  const paths = files.filter((p) => p.toLowerCase().endsWith(".md"));
  const campaignLink = linkFor(ctx.campaign.path, paths);

  let session = existing;
  if (!session) {
    const last = ctx.sessions[ctx.sessions.length - 1];
    const number = draft.createSessionNumber ?? (last?.number ?? 0) + 1;
    const path = uniquePath(ctx.folders.session, `Session ${number}`, taken);
    taken.add(path);
    paths.push(path);
    const fcDate = stringFm(last?.fm["fc-end"]) ?? stringFm(last?.fm["fc-date"]);
    sheet.create(
      path,
      newNote(
        "session",
        {
          name: fileName(path),
          "bts-session": String(number),
          "bts-status": "planned",
          "fc-date": fcDate ?? "",
        },
        campaignLink,
      ),
    );
    session = { path, name: fileName(path), fm: {}, number, status: "planned" };
  }

  const env: Env = {
    ctx,
    draft,
    sheet,
    taken,
    paths,
    session,
    sessionLink: linkFor(session.path, paths),
    campaignLink,
    builder: opts.builder ?? manualEncounterBuilder,
  };
  await planSessionText(env);
  await planPeople(env);
  await planEncounters(env);
  await patchSession(env, {
    set: defined({
      "bts-status": !existing || existing.status === "planned" ? "prepped" : undefined,
    }),
    addToList: { "bts-steps-done": steps },
  });

  return { label: `Pre-session: ${session.name}`, changes: sheet.changes(), notes: sheet.notes };
}
