import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findCampaigns } from "../../src/core/campaigns";
import type { ChangeSet } from "../../src/core/edit/changes";
import { buildNoteIndex, type NoteEntry } from "../../src/core/note-index";
import { buildContext, type CampaignContext } from "../../src/core/post-session/context";
import { noModelProvider, type DraftProvider } from "../../src/core/post-session/draft-provider";
import type { PrepDraft } from "../../src/core/pre-session/draft";
import { loadPrepContext, type PrepContext } from "../../src/core/pre-session/context";
import {
  manualEncounterBuilder,
  type EncounterBuilder,
} from "../../src/core/pre-session/encounter-builder";
import { buildPrepChangeSet } from "../../src/core/pre-session/plan";
import { PrepModal } from "../../src/ui/pre-session/prep-modal";
import { InMemoryWritableVault } from "../helpers/in-memory-writable-vault";
import { MockEl, notices } from "../mocks/obsidian";

vi.mock("../../src/core/pre-session/plan", () => ({ buildPrepChangeSet: vi.fn() }));
vi.mock("../../src/core/pre-session/context", () => ({ loadPrepContext: vi.fn() }));

const root = fileURLToPath(new URL("../../template-vault/campaigns/salt-road", import.meta.url));
const SESSION_2 = "campaigns/salt-road/sessions/Session 2.md";

function readTree(dir: string, prefix: string, out: Record<string, string>): void {
  for (const name of readdirSync(dir)) {
    const full = `${dir}/${name}`;
    if (statSync(full).isDirectory()) readTree(full, `${prefix}${name}/`, out);
    else out[`${prefix}${name}`] = readFileSync(full, "utf8");
  }
}

function fakePrep(ctx: CampaignContext, sessionPath: string | null): PrepContext {
  const session = ctx.sessions.find((s) => s.path === sessionPath) ?? null;
  return {
    base: ctx,
    session,
    sessionText: null,
    previous: ctx.sessions[0] ?? null,
    recap: "The party reached the ford.\nThe bandits fled.",
    strongStart: "",
    seeds: ["Meet the ferryman"],
    carried: [{ id: "s-1", text: "The ferryman is a spy" }],
    threads: ctx.threads.map((t, i) => ({ ...t, status: "open", touchedLast: i === 0 })),
    lastNpcs: ctx.npcs.slice(0, 1),
    creatures: [{ path: "bestiary/Road Bandit.md", name: "Road Bandit", fm: {} }],
    encounters: [{ path: "enc/Ambush.md", name: "Ambush at the Ford", fm: {}, sessionPath: null }],
    encounterFolder: "campaigns/salt-road/encounters",
  };
}

async function load(files?: Record<string, string>) {
  const all: Record<string, string> = files ?? {};
  if (!files) readTree(root, "campaigns/salt-road/", all);
  const vault = new InMemoryWritableVault(all);
  const idx = await buildNoteIndex(vault);
  const campaigns = findCampaigns(idx);
  const ctx = buildContext(idx, campaigns[0]!, campaigns);
  return { vault, ctx, idx };
}

interface Harness {
  modal: PrepModal;
  el: MockEl;
  drafts: (PrepDraft | null)[];
  applied: unknown[];
  vault: InMemoryWritableVault;
}

const settle = () => new Promise<void>((r) => setTimeout(r, 0));
const click = async (el: MockEl | undefined) => {
  if (!el) throw new Error("element not found");
  el.click();
  await settle();
};
const next = (h: Harness) => click(h.el.find("bts-walk-next"));
const skip = (h: Harness) => click(h.el.find("bts-walk-skip"));
const stepText = (h: Harness) => h.el.find("bts-walk-count")?.textContent;
const lastDraft = (): PrepDraft => {
  const calls = vi.mocked(buildPrepChangeSet).mock.calls;
  return calls[calls.length - 1]![2];
};
const TOTAL = "9";

async function open(
  opts: {
    provider?: DraftProvider;
    builder?: EncounterBuilder;
    files?: Record<string, string>;
    change?: ChangeSet;
  } = {},
): Promise<Harness> {
  const { vault, ctx, idx } = await load(opts.files);
  vi.mocked(loadPrepContext).mockImplementation((_v, _i, base, path) =>
    Promise.resolve(fakePrep(base, path)),
  );
  const before = await vault.read(SESSION_2).catch(() => "");
  vi.mocked(buildPrepChangeSet).mockResolvedValue(
    opts.change ?? {
      label: "Pre-session: Session 2",
      notes: [],
      changes: [{ path: SESSION_2, kind: "modify", before, after: `${before}\nPrepped.\n` }],
    },
  );
  const drafts: (PrepDraft | null)[] = [];
  const applied: unknown[] = [];
  const modal = new PrepModal({
    app: {} as never,
    ctx,
    vault,
    index: (): NoteEntry[] => idx,
    provider: opts.provider ?? noModelProvider,
    builder: opts.builder ?? manualEncounterBuilder,
    savedDraft: null,
    onDraft: (d) => {
      drafts.push(d ? structuredClone(d) : null);
      return Promise.resolve();
    },
    onApplied: (j) => {
      applied.push(j);
      return Promise.resolve();
    },
  });
  modal.open();
  await settle();
  return { modal, el: modal.contentEl as unknown as MockEl, drafts, applied, vault };
}

async function toReview(h: Harness) {
  while (stepText(h) !== `Step ${TOTAL} of ${TOTAL}`) await next(h);
}

const stubProvider: DraftProvider = {
  id: "stub",
  isAvailable: () => true,
  draft: () => Promise.resolve("Drafted opening."),
};

beforeEach(() => {
  notices.length = 0;
  vi.mocked(buildPrepChangeSet).mockReset();
  vi.mocked(loadPrepContext).mockReset();
});

describe("prep modal shell", () => {
  it("opens on step 1 with the default session, Back disabled and no Skip on the brief", async () => {
    const h = await open();
    expect(stepText(h)).toBe(`Step 1 of ${TOTAL}`);
    expect(h.el.find("bts-walk-title")?.textContent).toBe("Where we left off");
    expect(h.el.find("bts-walk-back")?.disabled).toBe(true);
    expect(h.el.find("bts-walk-skip")).toBeUndefined();
    expect(h.el.findTag("select")[0]?.value).toBe(SESSION_2);
    expect(vi.mocked(loadPrepContext).mock.calls[0]![3]).toBe(SESSION_2);
  });

  it("reloads the prep context when the session changes", async () => {
    const h = await open();
    const select = h.el.findTag("select")[0]!;
    const other = h.modal["opts"].ctx.sessions.find((s) => s.path !== SESSION_2)!;
    select.enter(other.path);
    await settle();
    expect(vi.mocked(loadPrepContext).mock.calls.at(-1)![3]).toBe(other.path);
  });

  it("walks Next to the review and builds the change set once", async () => {
    const h = await open();
    await toReview(h);
    expect(vi.mocked(buildPrepChangeSet)).toHaveBeenCalledTimes(1);
    expect(h.el.allText()).toContain(SESSION_2);
  });

  it("Next on an untouched step writes nothing to the draft", async () => {
    const h = await open();
    await toReview(h);
    expect(Object.keys(lastDraft())).toEqual(["sessionPath"]);
  });

  it("puts the strong start text in the draft, and Skip clears it", async () => {
    const h = await open();
    await next(h);
    expect(h.el.find("bts-walk-title")?.textContent).toBe("Strong start");
    h.el.findTag("textarea")[0]!.enter("Fog rolls in off the marsh.");
    await next(h);
    await click(h.el.find("bts-walk-back"));
    expect(h.el.findTag("textarea")[0]!.value).toBe("Fog rolls in off the marsh.");
    await skip(h);
    await toReview(h);
    expect(lastDraft().strongStart).toBeUndefined();
  });

  it("keeps the strong start when Next is used", async () => {
    const h = await open();
    await next(h);
    h.el.findTag("textarea")[0]!.enter("Fog rolls in.");
    await toReview(h);
    expect(lastDraft().strongStart).toEqual({ text: "Fog rolls in." });
  });

  it("appends a seed to the strong start with a Use button", async () => {
    const h = await open();
    await next(h);
    await click(h.el.findAll("bts-prep-use")[0]);
    expect(h.el.findTag("textarea")[0]!.value).toContain("Meet the ferryman");
  });

  it("saves the draft when the modal closes with content", async () => {
    const h = await open();
    await next(h);
    h.el.findTag("textarea")[0]!.enter("Half done");
    h.modal.close();
    await settle();
    expect(h.drafts.at(-1)?.strongStart?.text).toBe("Half done");
  });

  it("applies once and hands the journal to onApplied", async () => {
    const h = await open();
    await toReview(h);
    await click(h.el.find("bts-walk-next"));
    expect(h.applied).toHaveLength(1);
    expect(await h.vault.read(SESSION_2)).toContain("Prepped.");
    expect(notices.join(" ")).toMatch(/Undo last pre-session walkthrough/);
    expect(h.drafts.at(-1)).toBeNull();
  });

  it("rebuilds the review when a file changed underneath it", async () => {
    const h = await open();
    await toReview(h);
    await h.vault.modify(SESSION_2, await h.vault.read(SESSION_2), "edited elsewhere\n");
    await click(h.el.find("bts-walk-next"));
    expect(notices.join(" ")).toMatch(/changed while you were working/);
    expect(vi.mocked(buildPrepChangeSet)).toHaveBeenCalledTimes(2);
    expect(h.applied).toHaveLength(0);
  });

  it("offers to create a session when the campaign has none", async () => {
    const h = await open({
      files: { "c/Camp.md": "---\nbts-type: campaign\nbts-id: camp\n---\n" },
    });
    expect(h.el.allText()).toMatch(/no sessions yet/i);
    await click(h.el.find("bts-walk-create-session"));
    await toReview(h);
    expect(lastDraft().createSessionNumber).toBe(1);
  });

  it("asks for an explicit pick when every session is played, and holds Next until then", async () => {
    const played = "c/Session 1.md";
    const h = await open({
      files: {
        "c/Camp.md": "---\nbts-type: campaign\nbts-id: camp\n---\n",
        [played]:
          '---\nbts-type: session\nbts-campaign: "[[Camp]]"\nbts-session: 1\nbts-status: played\n---\n',
      },
    });
    const select = h.el.findTag("select")[0]!;
    expect(select.value).toBe("");
    expect(h.el.find("bts-walk-next")?.disabled).toBe(true);
    select.enter(played);
    await settle();
    expect(h.el.find("bts-walk-next")?.disabled).toBe(false);
  });
});

describe("prep step forms", () => {
  it("shows the brief with recap, seeds, carried secrets, threads and NPCs", async () => {
    const h = await open();
    const text = h.el.allText();
    expect(text).toContain("The party reached the ford.");
    expect(text).toContain("Meet the ferryman");
    expect(text).toContain("The ferryman is a spy");
  });

  it("records the threads in play", async () => {
    const h = await open();
    await next(h);
    await next(h);
    const box = h.el.findAll("bts-walk-check")[0]!.findTag("input")[0]!;
    await click(box);
    await toReview(h);
    expect(lastDraft().threads?.inPlay).toHaveLength(1);
  });

  it("suggests a scene per thread in play and keeps typed beats one per line", async () => {
    const h = await open();
    await next(h);
    await next(h);
    await click(h.el.findAll("bts-walk-check")[0]!.findTag("input")[0]);
    await next(h);
    expect(h.el.find("bts-walk-title")?.textContent).toBe("Scenes");
    await click(h.el.findAll("bts-walk-check")[0]!.findTag("input")[0]);
    h.el.findTag("textarea")[0]!.enter("A chase\n\nA toll gate");
    await toReview(h);
    const add = lastDraft().scenes?.add ?? [];
    expect(add).toHaveLength(3);
    expect(add[0]).toMatch(/^Move on: /);
    expect(add.slice(1)).toEqual(["A chase", "A toll gate"]);
  });

  it("records new secrets one per line", async () => {
    const h = await open();
    for (let i = 0; i < 4; i++) await next(h);
    expect(h.el.find("bts-walk-title")?.textContent).toBe("Secrets and clues");
    h.el.findTag("textarea")[0]!.enter("The toll keeper lies\nThe bridge is weak");
    await toReview(h);
    expect(lastDraft().secrets?.add).toEqual(["The toll keeper lies", "The bridge is weak"]);
  });

  it("adds a new NPC and ticks an existing one", async () => {
    const h = await open();
    for (let i = 0; i < 5; i++) await next(h);
    expect(h.el.find("bts-walk-title")?.textContent).toBe("NPCs");
    await click(h.el.findAll("bts-walk-check")[0]!.findTag("input")[0]);
    await click(h.el.find("bts-walk-add"));
    h.el.find("bts-walk-new-name")!.enter("Old Ketta");
    await toReview(h);
    expect(lastDraft().npcs?.appear).toHaveLength(1);
    expect(lastDraft().npcs?.added).toEqual([{ name: "Old Ketta" }]);
  });

  it("adds a new place", async () => {
    const h = await open();
    for (let i = 0; i < 6; i++) await next(h);
    expect(h.el.find("bts-walk-title")?.textContent).toBe("Places");
    await click(h.el.find("bts-walk-add"));
    h.el.find("bts-walk-new-name")!.enter("The Toll Bridge");
    await toReview(h);
    expect(lastDraft().places?.added).toEqual([{ name: "The Toll Bridge" }]);
  });

  it("links an existing encounter and builds a new one with a creature row", async () => {
    const h = await open();
    for (let i = 0; i < 7; i++) await next(h);
    expect(h.el.find("bts-walk-title")?.textContent).toBe("Encounters");
    await click(h.el.findAll("bts-walk-check")[0]!.findTag("input")[0]);
    await click(h.el.find("bts-walk-add"));
    h.el.find("bts-walk-new-name")!.enter("Bridge Ambush");
    await click(h.el.find("bts-prep-add-creature"));
    h.el.find("bts-prep-creature-name")!.enter("Road Bandit");
    h.el.find("bts-prep-creature-count")!.enter("3");
    await toReview(h);
    expect(lastDraft().encounters).toEqual({
      link: ["enc/Ambush.md"],
      added: [{ name: "Bridge Ambush", creatures: [{ name: "Road Bandit", count: 3 }] }],
    });
  });

  it("hides the builder button for the manual builder and shows it for an available one", async () => {
    const manual = await open();
    for (let i = 0; i < 7; i++) await next(manual);
    expect(manual.el.find("bts-prep-build")).toBeUndefined();

    const fake: EncounterBuilder = {
      id: "fake",
      isAvailable: () => true,
      build: () =>
        Promise.resolve({ name: "Built", creatures: [{ name: "Road Bandit", count: 2 }] }),
      rate: () => Promise.resolve(null),
    };
    const h = await open({ builder: fake });
    for (let i = 0; i < 7; i++) await next(h);
    await click(h.el.find("bts-prep-build"));
    await toReview(h);
    expect(lastDraft().encounters?.added).toEqual([
      { name: "Built", creatures: [{ name: "Road Bandit", count: 2 }] },
    ]);
  });

  it("uses the builder's label and keeps its state through a count edit", async () => {
    const fake: EncounterBuilder = {
      id: "fake",
      label: "Open encounter builder",
      isAvailable: () => true,
      build: () =>
        Promise.resolve({
          name: "Built",
          notes: "From the builder",
          build: { party: [3, 3, 3, 3] },
          creatures: [{ name: "Road Bandit", count: 2 }],
        }),
      rate: () => Promise.resolve(null),
    };
    const h = await open({ builder: fake });
    for (let i = 0; i < 7; i++) await next(h);
    const button = h.el.find("bts-prep-build");
    expect(button?.allText()).toContain("Open encounter builder");
    await click(button);
    h.el.find("bts-prep-creature-count")!.enter("4");
    await toReview(h);
    expect(lastDraft().encounters?.added).toEqual([
      {
        name: "Built",
        notes: "From the builder",
        build: { party: [3, 3, 3, 3] },
        creatures: [{ name: "Road Bandit", count: 4 }],
      },
    ]);
  });

  it("falls back to Build with <id> when the builder has no label", async () => {
    const fake: EncounterBuilder = {
      id: "fake",
      isAvailable: () => true,
      build: () => Promise.resolve(null),
      rate: () => Promise.resolve(null),
    };
    const h = await open({ builder: fake });
    for (let i = 0; i < 7; i++) await next(h);
    expect(h.el.find("bts-prep-build")?.allText()).toContain("Build with fake");
  });

  it("shows empty states when the campaign has no threads, NPCs or encounters", async () => {
    const h = await open();
    vi.mocked(loadPrepContext).mockImplementation((_v, _i, base, path) =>
      Promise.resolve({
        ...fakePrep(base, path),
        threads: [],
        lastNpcs: [],
        encounters: [],
        recap: "",
        seeds: [],
        carried: [],
        creatures: [],
      }),
    );
    h.el.findTag("select")[0]!.enter(h.modal["opts"].ctx.sessions[0]!.path);
    await settle();
    expect(h.el.allText()).toMatch(/no open threads/i);
  });

  it("shows the provider button only when a provider is available", async () => {
    const without = await open();
    await next(without);
    expect(without.el.findByText("Draft with")).toBeUndefined();
    const h = await open({ provider: stubProvider });
    await next(h);
    await click(h.el.findByText("Draft with stub"));
    expect(h.el.findTag("textarea")[0]!.value).toBe("Drafted opening.");
    await toReview(h);
    expect(lastDraft().strongStart?.text).toBe("Drafted opening.");
  });
});
