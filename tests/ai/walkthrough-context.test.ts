import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findCampaigns } from "../../src/core/campaigns";
import { buildNoteIndex, type NoteEntry } from "../../src/core/note-index";
import { buildContext, type CampaignContext } from "../../src/core/post-session/context";
import type { DraftProvider, DraftRequest } from "../../src/core/post-session/draft-provider";
import { loadPrepContext, type PrepContext } from "../../src/core/pre-session/context";
import { manualEncounterBuilder } from "../../src/core/pre-session/encounter-builder";
import { WalkthroughModal } from "../../src/ui/post-session/walkthrough-modal";
import { PrepModal } from "../../src/ui/pre-session/prep-modal";
import { InMemoryWritableVault } from "../helpers/in-memory-writable-vault";
import { MockEl, notices } from "../mocks/obsidian";

vi.mock("../../src/core/pre-session/context", () => ({ loadPrepContext: vi.fn() }));

const root = fileURLToPath(new URL("../../template-vault/campaigns/salt-road", import.meta.url));

function readTree(dir: string, prefix: string, out: Record<string, string>): void {
  for (const name of readdirSync(dir)) {
    const full = `${dir}/${name}`;
    if (statSync(full).isDirectory()) readTree(full, `${prefix}${name}/`, out);
    else out[`${prefix}${name}`] = readFileSync(full, "utf8");
  }
}

async function load() {
  const all: Record<string, string> = {};
  readTree(root, "campaigns/salt-road/", all);
  const vault = new InMemoryWritableVault(all);
  const idx = await buildNoteIndex(vault);
  const campaigns = findCampaigns(idx);
  const ctx = buildContext(idx, campaigns[0]!, campaigns);
  return { vault, ctx, idx };
}

const settle = () => new Promise<void>((r) => setTimeout(r, 0));
const click = async (el: MockEl | undefined) => {
  if (!el) throw new Error("element not found");
  el.click();
  await settle();
};

interface Recorder {
  provider: DraftProvider;
  requests: DraftRequest[];
}
function recorder(over: { reports?: boolean; result?: string | null } = {}): Recorder {
  const requests: DraftRequest[] = [];
  const provider: DraftProvider = {
    id: "rec",
    isAvailable: () => true,
    ...(over.reports ? { reportsOwnOutcome: true as const } : {}),
    draft: (r) => {
      requests.push(structuredClone(r));
      return Promise.resolve(over.result === undefined ? "Drafted." : over.result);
    },
  };
  return { provider, requests };
}

async function openPost(provider: DraftProvider) {
  const { vault, ctx } = await load();
  const modal = new WalkthroughModal({
    app: {} as never,
    ctx,
    vault,
    provider,
    savedDraft: null,
    onDraft: () => Promise.resolve(),
    onApplied: () => Promise.resolve(),
  });
  modal.open();
  await settle();
  return { modal, el: modal.contentEl as unknown as MockEl, ctx };
}

async function toStep(h: { el: MockEl }, title: string) {
  for (let i = 0; i < 12 && h.el.find("bts-walk-title")?.textContent !== title; i++) {
    await click(h.el.find("bts-walk-next"));
  }
  expect(h.el.find("bts-walk-title")?.textContent).toBe(title);
}

const draftButtons = (el: MockEl) => el.findAll("bts-walk-ai");

function type(el: MockEl, value: string) {
  el.value = value;
  el.dispatch("input");
}

async function logStep(h: { el: MockEl }, what: string, recap = "") {
  await toStep(h, "Log and recap");
  const areas = h.el.findTag("textarea");
  type(areas[0]!, what);
  if (recap) type(areas[1]!, recap);
}

const labelOf = (r: DraftRequest, label: string) => r.context.find((c) => c.label === label);

beforeEach(() => {
  notices.length = 0;
});

describe("post-session draft context", () => {
  it("sends the log's notes with a recap request, read when Draft is pressed", async () => {
    const rec = recorder();
    const h = await openPost(rec.provider);
    await logStep(h, "The party crossed the ford.");
    const recapButton = draftButtons(h.el)[1]!.findTag("button")[0];
    // Typed after the page was drawn: the request must see the latest text.
    type(h.el.findTag("textarea")[0]!, "The party crossed the ford and met a ferryman.");
    await click(recapButton);
    const r = rec.requests[0]!;
    expect(r.kind).toBe("recap");
    expect(labelOf(r, "What happened")?.text).toBe(
      "The party crossed the ford and met a ferryman.",
    );
  });

  it("sends no extra context with a log request", async () => {
    const rec = recorder();
    const h = await openPost(rec.provider);
    await logStep(h, "Notes");
    await click(draftButtons(h.el)[0]!.findTag("button")[0]);
    expect(rec.requests[0]!.kind).toBe("log");
    expect(rec.requests[0]!.context).toEqual([]);
  });

  it("sends the NPC's name and the notes with an npc-update request", async () => {
    const rec = recorder();
    const h = await openPost(rec.provider);
    await logStep(h, "Vera was cornered.");
    await toStep(h, "NPCs");
    const toggle = h.el.findAll("bts-walk-update-toggle")[0]!;
    await click(toggle);
    const name = h.ctx.npcs[0]!.name;
    await click(draftButtons(h.el)[0]!.findTag("button")[0]);
    const r = rec.requests[0]!;
    expect(r.kind).toBe("npc-update");
    expect(labelOf(r, "NPC")?.text).toBe(name);
    expect(labelOf(r, "What happened")?.text).toBe("Vera was cornered.");
  });

  it("sends the thread's name and the notes with a thread-update request", async () => {
    const rec = recorder();
    const h = await openPost(rec.provider);
    await logStep(h, "The tithe was refused.");
    await toStep(h, "Threads");
    await click(h.el.findAll("bts-walk-update-toggle")[0]);
    await click(draftButtons(h.el)[0]!.findTag("button")[0]);
    const r = rec.requests[0]!;
    expect(r.kind).toBe("thread-update");
    expect(labelOf(r, "Thread")?.text).toBe(h.ctx.threads[0]!.name);
    expect(labelOf(r, "What happened")?.text).toBe("The tithe was refused.");
  });

  it("sends the notes with a next-seeds request", async () => {
    const rec = recorder();
    const h = await openPost(rec.provider);
    await logStep(h, "A stranger left a map.");
    await toStep(h, "Next session");
    await click(draftButtons(h.el)[0]!.findTag("button")[0]);
    expect(rec.requests[0]!.kind).toBe("next-seeds");
    expect(labelOf(rec.requests[0]!, "What happened")?.text).toBe("A stranger left a map.");
  });

  it("leaves out a What happened block when the log is empty", async () => {
    const rec = recorder();
    const h = await openPost(rec.provider);
    await toStep(h, "Next session");
    await click(draftButtons(h.el)[0]!.findTag("button")[0]);
    expect(labelOf(rec.requests[0]!, "What happened")).toBeUndefined();
  });

  it("adds no notice when a provider that reports its own outcome returns null", async () => {
    const quiet = recorder({ reports: true, result: null });
    const h = await openPost(quiet.provider);
    await toStep(h, "Log and recap");
    await click(draftButtons(h.el)[0]!.findTag("button")[0]);
    expect(notices).toEqual([]);

    const loud = recorder({ result: null });
    const g = await openPost(loud.provider);
    await toStep(g, "Log and recap");
    await click(draftButtons(g.el)[0]!.findTag("button")[0]);
    expect(notices).toContain("The provider returned no draft.");
  });
});

describe("pre-session draft context", () => {
  async function openPre(provider: DraftProvider) {
    const { vault, ctx, idx } = await load();
    const prep: PrepContext = {
      base: ctx,
      session: ctx.sessions[0] ?? null,
      sessionText: null,
      previous: ctx.sessions[0] ?? null,
      recap: "The party reached the ford.",
      strongStart: "",
      seeds: [],
      carried: [],
      threads: [
        { ...ctx.threads[0]!, status: "open", touchedLast: true },
        ...(ctx.threads[1] ? [{ ...ctx.threads[1], status: "open", touchedLast: false }] : []),
      ],
      lastNpcs: [],
      creatures: [],
      encounters: [],
      encounterFolder: "campaigns/salt-road/encounters",
    };
    vi.mocked(loadPrepContext).mockResolvedValue(prep);
    const modal = new PrepModal({
      app: {} as never,
      ctx,
      vault,
      index: (): NoteEntry[] => idx,
      provider,
      builder: manualEncounterBuilder,
      savedDraft: null,
      onDraft: () => Promise.resolve(),
      onApplied: () => Promise.resolve(),
    });
    modal.open();
    await settle();
    return { el: modal.contentEl as unknown as MockEl, prep };
  }

  it("sends the recap and the open thread names with scene-ideas and secret-ideas", async () => {
    const rec = recorder();
    const h = await openPre(rec.provider);
    await toStep(h, "Scenes");
    await click(draftButtons(h.el)[0]!.findTag("button")[0]);
    await toStep(h, "Secrets and clues");
    await click(draftButtons(h.el)[0]!.findTag("button")[0]);
    const [scenes, secrets] = rec.requests;
    expect(scenes!.kind).toBe("scene-ideas");
    expect(secrets!.kind).toBe("secret-ideas");
    for (const r of [scenes!, secrets!]) {
      expect(labelOf(r, "Recap")?.text).toBe("The party reached the ford.");
      const names = h.prep.threads.map((t) => t.name).join("\n");
      expect(labelOf(r, "Open threads")?.text).toBe(names);
    }
  });

  it("sends the recap and open thread names with strong-start too", async () => {
    const rec = recorder();
    const h = await openPre(rec.provider);
    await toStep(h, "Strong start");
    await click(draftButtons(h.el)[0]!.findTag("button")[0]);
    const r = rec.requests[0]!;
    expect(labelOf(r, "Recap")?.text).toBe("The party reached the ford.");
    expect(labelOf(r, "Open threads")?.text).toContain(h.prep.threads[0]!.name);
  });
});

export type { CampaignContext };
