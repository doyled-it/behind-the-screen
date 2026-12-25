import {
  addSecrets,
  appendToSection,
  listSecrets,
  setOpenSection,
  tickSecrets,
  type Secret,
} from "../edit/callout";
import type { ChangeSet, FileChange } from "../edit/changes";
import { patchFrontmatter, type FmPatch } from "../edit/frontmatter-edit";
import { linkFor } from "../edit/links";
import type { VaultAdapter } from "../vault-adapter";
import type { CampaignContext, SessionRef } from "./context";
import { completedSteps, type Draft } from "./draft";
import { nextSession } from "./pick-session";
import { newNote, uniquePath, type NoteKind } from "./skeletons";

interface Slot {
  kind: "create" | "modify";
  before?: string;
  text: string;
}

/** The notes the plan touches, keyed by path, so a file appears once however many steps edit it. */
class Sheet {
  private readonly slots = new Map<string, Slot>();
  readonly notes: string[] = [];

  constructor(private readonly vault: VaultAdapter) {}

  async get(path: string): Promise<string | null> {
    const known = this.slots.get(path);
    if (known) return known.text;
    try {
      const text = await this.vault.read(path);
      this.slots.set(path, { kind: "modify", before: text, text });
      return text;
    } catch {
      this.notes.push(`Could not read ${path}, so it was left out.`);
      return null;
    }
  }

  async edit(path: string, fn: (text: string) => string): Promise<void> {
    const text = await this.get(path);
    const slot = this.slots.get(path);
    if (text === null || !slot) return;
    slot.text = fn(text);
  }

  create(path: string, text: string): void {
    this.slots.set(path, { kind: "create", text });
  }

  changes(): FileChange[] {
    const out: FileChange[] = [];
    for (const [path, slot] of this.slots) {
      if (slot.kind === "create") out.push({ path, kind: "create", after: slot.text });
      else if (slot.text !== slot.before) {
        out.push({ path, kind: "modify", before: slot.before, after: slot.text });
      }
    }
    return out;
  }
}

interface Env {
  ctx: CampaignContext;
  draft: Draft;
  sheet: Sheet;
  taken: Set<string>;
  paths: string[];
  session: SessionRef;
  sessionLink: string;
  campaignLink: string;
  /** Where carried secrets and seeds go: the next session, existing or about to be created. */
  nextPath: string | null;
}

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");

/** A link to a note by path (shortest unambiguous form), or to a bare name. */
function refLink(env: Env, value: string): string {
  if (/^\[\[.*\]\]$/.test(value)) return value;
  return env.paths.includes(value) ? linkFor(value, env.paths) : `[[${value}]]`;
}

function datedLine(env: Env, text: string): string {
  return `Session ${env.session.number}: ${text}`;
}

function hasKey(text: string, key: string): boolean {
  const block = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  return new RegExp(`^${key}\\s*:`, "m").test(block);
}

/** Add a line at the end of a note, unless it is already there. Line endings are kept. */
function appendLine(text: string, line: string): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  if (text.split(/\r?\n/).some((l) => l.trim() === line)) return text;
  const sep = text === "" || /\r?\n$/.test(text) ? "" : eol;
  return `${text}${sep}${eol}${line}${eol}`;
}

/** Create a note from its skeleton in the type's folder. Returns its link. */
function addNote(
  env: Env,
  type: NoteKind,
  folder: string,
  name: string,
  fields: Record<string, string>,
): string {
  const same = uniquePath(folder, name, new Set());
  // A note of this campaign already has the name: link to it, so planning again changes nothing.
  if (env.ctx.allPaths.includes(same)) return linkFor(same, env.paths);
  const path = uniquePath(folder, name, env.taken);
  env.taken.add(path);
  env.paths.push(path);
  const fileTitle = fileName(path);
  env.sheet.create(path, newNote(type, { ...fields, name: fileTitle }, env.campaignLink));
  return linkFor(path, env.paths);
}

function patchSession(env: Env, patch: FmPatch): Promise<void> {
  return env.sheet.edit(env.session.path, (t) => patchFrontmatter(t, patch));
}

function patchNote(
  path: string,
  patch: FmPatch | ((text: string) => FmPatch),
  env: Env,
  line?: string,
) {
  return env.sheet.edit(path, (t) => {
    const out = patchFrontmatter(t, typeof patch === "function" ? patch(t) : patch);
    return line ? appendLine(out, line) : out;
  });
}

function defined(values: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).filter(([, v]) => v !== undefined && v !== ""),
  ) as Record<string, string>;
}

async function planWhen(env: Env): Promise<void> {
  const w = env.draft.when;
  if (!w) return;
  await patchSession(env, {
    set: defined({
      "bts-status": "played",
      "bts-played": w.played,
      "fc-date": w.fcDate,
      "fc-end": w.fcEnd,
    }),
    addToList: { "bts-pcs-present": w.attendees.map((p) => refLink(env, p)) },
  });
  for (const e of w.events) {
    addNote(env, "event", env.ctx.folders.event, e.name, {
      "fc-date": e.date,
      "fc-display-name": e.name,
      "bts-session": env.sessionLink,
      body: e.description ?? "",
    });
  }
}

async function planLog(env: Env): Promise<void> {
  const log = env.draft.log;
  if (!log) return;
  const gm = log.gm.split(/\r?\n/).map((l) => l.trimEnd());
  await env.sheet.edit(env.session.path, (t) => {
    let out = gm.some((l) => l !== "") ? appendToSection(t, "Log", gm) : t;
    if (log.recap.trim() !== "") out = setOpenSection(out, "Recap", log.recap.trim());
    return out;
  });
}

function matches(secret: Secret, token: string): boolean {
  const line = /^line:(\d+)$/.exec(token);
  if (line) return secret.line === Number(line[1]);
  return secret.id !== null && secret.id === token.replace(/^\^/, "");
}

async function planSecrets(env: Env): Promise<void> {
  const s = env.draft.secrets;
  if (!s) return;
  const text = await env.sheet.get(env.session.path);
  if (text === null) return;
  const all = listSecrets(text);
  const revealed = all.filter((x) => s.revealed.some((t) => matches(x, t)));
  const ids = revealed.flatMap((x) => (x.id ? [x.id] : []));
  const lines = revealed.filter((x) => !x.id).map((x) => x.line);
  await env.sheet.edit(env.session.path, (t) => tickSecrets(t, ids, lines));
  const carry = all.filter((x) => s.carry.some((t) => matches(x, t)));
  if (carry.length === 0) return;
  if (env.nextPath === null) {
    env.sheet.notes.push(
      "There is no next session, so the secrets to carry forward were not copied. Create one and run this again.",
    );
    return;
  }
  const items = carry.map((x) => ({ id: x.id, text: x.text }));
  await env.sheet.edit(env.nextPath, (t) => addSecrets(t, items));
}

async function planNpcs(env: Env): Promise<void> {
  const n = env.draft.npcs;
  if (!n) return;
  const links: string[] = [];
  for (const u of n.updates) {
    links.push(refLink(env, u.path));
    await patchNote(
      u.path,
      (t) => ({
        set: {
          ...defined({
            "bts-status": u.status,
            "bts-location": u.location ? refLink(env, u.location) : undefined,
          }),
          ...(hasKey(t, "bts-first-seen") ? {} : { "bts-first-seen": env.sessionLink }),
        },
      }),
      env,
      u.note?.trim() ? datedLine(env, u.note.trim()) : undefined,
    );
  }
  for (const a of n.added) {
    links.push(
      addNote(env, "npc", env.ctx.folders.npc, a.name, {
        "bts-role": a.role ?? "",
        "bts-status": a.status || "alive",
        "bts-first-seen": env.sessionLink,
      }),
    );
  }
  await patchSession(env, { addToList: { "bts-npcs": links } });
}

const THREAD_ACTION = {
  advance: { status: "open", text: "Advanced." },
  resolve: { status: "resolved", text: "Resolved." },
  dormant: { status: "dormant", text: "Set aside." },
  reopen: { status: "open", text: "Reopened." },
} as const;

async function planThreads(env: Env): Promise<void> {
  const th = env.draft.threads;
  if (!th) return;
  const links: string[] = [];
  for (const u of th.updates) {
    links.push(refLink(env, u.path));
    const action = THREAD_ACTION[u.action];
    const patch: FmPatch =
      u.action === "resolve"
        ? { set: { "bts-status": action.status, "bts-closed": env.sessionLink } }
        : u.action === "reopen"
          ? { set: { "bts-status": action.status }, remove: ["bts-closed"] }
          : { set: { "bts-status": action.status } };
    await patchNote(u.path, patch, env, datedLine(env, u.note?.trim() || action.text));
  }
  for (const a of th.added) {
    links.push(
      addNote(env, "thread", env.ctx.folders.thread, a.name, {
        "bts-kind": a.kind,
        "bts-status": "open",
        "bts-opened": env.sessionLink,
      }),
    );
  }
  await patchSession(env, { addToList: { "bts-threads": links } });
}

async function planLoot(env: Env): Promise<void> {
  const l = env.draft.loot;
  if (!l) return;
  for (const a of l.added) {
    addNote(env, "loot", env.ctx.folders.loot, a.name, {
      "bts-status": a.holder ? "held" : "unclaimed",
      "bts-holder": a.holder ? refLink(env, a.holder) : "",
      "bts-found": env.sessionLink,
      "bts-value": a.value ?? "",
      "bts-rarity": a.rarity ?? "",
      body: a.description ?? "",
    });
  }
  for (const u of l.updates) {
    await patchNote(
      u.path,
      {
        set: defined({
          "bts-holder": u.holder ? refLink(env, u.holder) : undefined,
          "bts-status": u.status,
        }),
      },
      env,
    );
  }
}

async function planPlaces(env: Env): Promise<void> {
  const p = env.draft.places;
  if (!p) return;
  const links = p.visited.map((v) => refLink(env, v));
  for (const a of p.added) {
    links.push(
      addNote(env, "location", env.ctx.folders.location, a.name, {
        "bts-parent": a.parent ? refLink(env, a.parent) : "",
        "bts-kind": a.kind ?? "",
      }),
    );
  }
  await patchSession(env, { addToList: { "bts-locations": links } });
}

async function planNext(env: Env): Promise<void> {
  const n = env.draft.next;
  if (!n) return;
  const seeds = n.seeds.map((s) => s.trim()).filter((s) => s !== "");
  if (seeds.length === 0) return;
  if (env.nextPath === null) {
    env.sheet.notes.push(
      "There is no next session, so the seeds were not written. Tick the box to create one.",
    );
    return;
  }
  await env.sheet.edit(env.nextPath, (t) =>
    appendToSection(
      t,
      "Scenes",
      seeds.map((s) => `- ${s}`),
    ),
  );
}

function sessionRef(ctx: CampaignContext, draft: Draft): SessionRef | null {
  if (draft.sessionPath === null) return null;
  const known = ctx.sessions.find((s) => s.path === draft.sessionPath);
  if (known) return known;
  const raw = Number(fileName(draft.sessionPath).replace(/\D+/g, ""));
  return {
    path: draft.sessionPath,
    name: fileName(draft.sessionPath),
    fm: {},
    number: Number.isFinite(raw) ? raw : 0,
    status: undefined,
  };
}

/**
 * Turn the DM's answers into the notes to write. Pure apart from reading notes through `vault`.
 * Every step is idempotent: planning again after the change set is applied gives no changes.
 */
export async function buildChangeSet(
  vault: VaultAdapter,
  ctx: CampaignContext,
  draft: Draft,
): Promise<ChangeSet> {
  const steps = completedSteps(draft);
  const existing = sessionRef(ctx, draft);
  const label = `Post-session: ${existing?.name ?? "new session"}`;
  if (steps.length === 0) return { label, changes: [], notes: [] };

  const files = await vault.listFiles();
  const sheet = new Sheet(vault);
  const taken = new Set(files);
  // Links must be unambiguous across the whole vault, not only this campaign.
  const paths = files.filter((p) => p.toLowerCase().endsWith(".md"));
  const base: Pick<Env, "ctx" | "draft" | "sheet" | "taken" | "paths"> = {
    ctx,
    draft,
    sheet,
    taken,
    paths,
  };
  const campaignLink = linkFor(ctx.campaign.path, paths);

  let session = existing;
  let sessionLink: string;
  if (session) {
    sessionLink = linkFor(session.path, paths);
  } else {
    const last = ctx.sessions[ctx.sessions.length - 1]?.number ?? 0;
    const number = draft.createSessionNumber ?? last + 1;
    const name = `Session ${number}`;
    const path = uniquePath(ctx.folders.session, name, taken);
    taken.add(path);
    paths.push(path);
    sheet.create(
      path,
      newNote(
        "session",
        { name: fileName(path), "bts-session": String(number), "bts-status": "planned" },
        campaignLink,
      ),
    );
    session = { path, name: fileName(path), fm: {}, number, status: "planned" };
    sessionLink = linkFor(path, paths);
  }

  let nextPath = nextSession(ctx, session)?.path ?? null;
  if (nextPath === null && draft.next?.createNext) {
    const number = session.number + 1;
    const path = uniquePath(ctx.folders.session, `Session ${number}`, taken);
    taken.add(path);
    paths.push(path);
    const fcDate =
      draft.when?.fcEnd ||
      draft.when?.fcDate ||
      stringFm(session.fm["fc-end"]) ||
      stringFm(session.fm["fc-date"]);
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
    nextPath = path;
  }

  const env: Env = { ...base, session, sessionLink, campaignLink, nextPath };
  await planWhen(env);
  await planLog(env);
  await planSecrets(env);
  await planNpcs(env);
  await planThreads(env);
  await planLoot(env);
  await planPlaces(env);
  await planNext(env);
  await patchSession(env, { addToList: { "bts-steps-done": steps } });

  return { label: `Post-session: ${session.name}`, changes: sheet.changes(), notes: sheet.notes };
}

function stringFm(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}
