import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findCampaigns } from "../../src/core/campaigns";
import type { ChangeSet } from "../../src/core/edit/changes";
import { buildNoteIndex } from "../../src/core/note-index";
import { buildContext, type CampaignContext } from "../../src/core/post-session/context";
import type { Draft } from "../../src/core/post-session/draft";
import { noModelProvider, type DraftProvider } from "../../src/core/post-session/draft-provider";
import { buildChangeSet } from "../../src/core/post-session/plan";
import { WalkthroughModal } from "../../src/ui/post-session/walkthrough-modal";
import { InMemoryWritableVault } from "../helpers/in-memory-writable-vault";
import { MockEl, notices } from "../mocks/obsidian";

vi.mock("../../src/core/post-session/plan", () => ({ buildChangeSet: vi.fn() }));

const root = fileURLToPath(new URL("../../template-vault/campaigns/salt-road", import.meta.url));

function readTree(dir: string, prefix: string, out: Record<string, string>): void {
  for (const name of readdirSync(dir)) {
    const full = `${dir}/${name}`;
    if (statSync(full).isDirectory()) readTree(full, `${prefix}${name}/`, out);
    else out[`${prefix}${name}`] = readFileSync(full, "utf8");
  }
}

const SESSION_2 = "campaigns/salt-road/sessions/Session 2.md";

async function load(files?: Record<string, string>) {
  const all: Record<string, string> = files ?? {};
  if (!files) readTree(root, "campaigns/salt-road/", all);
  const vault = new InMemoryWritableVault(all);
  const index = await buildNoteIndex(vault);
  const campaigns = findCampaigns(index);
  const ctx = buildContext(index, campaigns[0]!, campaigns);
  return { vault, ctx };
}

/** A change set that puts the GM log into Session 2 and adds a note, so the review has real diffs. */
function fakePlan(vault: InMemoryWritableVault) {
  vi.mocked(buildChangeSet).mockImplementation(async (_v, _c, draft: Draft) => {
    const changes: ChangeSet["changes"] = [];
    if (draft.log) {
      const before = await vault.read(SESSION_2);
      changes.push({
        path: SESSION_2,
        kind: "modify",
        before,
        after: before.replace("Not yet played.", draft.log.gm),
      });
      changes.push({ path: "campaigns/salt-road/npcs/New.md", kind: "create", after: "# New\n" });
    }
    return { label: "Post-session: Session 2", changes, notes: [] };
  });
}

interface Harness {
  modal: WalkthroughModal;
  el: MockEl;
  drafts: (Draft | null)[];
  applied: unknown[];
  vault: InMemoryWritableVault;
  ctx: CampaignContext;
}

async function open(
  opts: {
    provider?: DraftProvider;
    files?: Record<string, string>;
    saved?: { campaignId: string; draft: Draft; savedAt: string } | null;
  } = {},
): Promise<Harness> {
  const { vault, ctx } = await load(opts.files);
  fakePlan(vault);
  const drafts: (Draft | null)[] = [];
  const applied: unknown[] = [];
  const modal = new WalkthroughModal({
    app: {} as never,
    ctx,
    vault,
    provider: opts.provider ?? noModelProvider,
    savedDraft: opts.saved ?? null,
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
  return { modal, el: modal.contentEl as unknown as MockEl, drafts, applied, vault, ctx };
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
const lastDraft = () => {
  const calls = vi.mocked(buildChangeSet).mock.calls;
  return calls[calls.length - 1]![2];
};

async function toReview(h: Harness) {
  while (stepText(h) !== "Step 9 of 9") await next(h);
}

const stubProvider: DraftProvider = {
  id: "stub",
  isAvailable: () => true,
  draft: () => Promise.resolve("Drafted by the stub."),
};

const EMPTY_CAMPAIGN = { "c/Camp.md": "---\nbts-type: campaign\nbts-id: camp\n---\n" };

beforeEach(() => {
  notices.length = 0;
  vi.mocked(buildChangeSet).mockReset();
});

describe("walkthrough shell", () => {
  it("opens on step 1 of 9 with the default session, Back disabled and help text", async () => {
    const h = await open();
    expect(stepText(h)).toBe("Step 1 of 9");
    expect(h.el.find("bts-walk-title")?.textContent).toBe("When and who");
    expect(h.el.find("bts-walk-back")?.disabled).toBe(true);
    expect(h.el.find("bts-walk-help")?.textContent).toMatch(/played date/);
    expect(h.el.find("bts-walk-progress")?.getAttribute("value")).toBe("1");
    expect(h.el.find("bts-walk-progress")?.getAttribute("max")).toBe("9");
    expect(h.el.findTag("select")[0]?.value).toBe(SESSION_2);
  });

  it("Skip moves on and leaves the draft key absent, even after typing", async () => {
    const h = await open();
    await next(h);
    expect(stepText(h)).toBe("Step 2 of 9");
    h.el.findTag("textarea")[0]!.enter("Typed then skipped");
    await skip(h);
    expect(stepText(h)).toBe("Step 3 of 9");
    await toReview(h);
    expect(lastDraft().log).toBeUndefined();
  });

  it("Next on an untouched step behaves like Skip", async () => {
    const h = await open();
    await next(h);
    await next(h);
    expect(stepText(h)).toBe("Step 3 of 9");
    await toReview(h);
    expect(Object.keys(lastDraft())).toEqual(["sessionPath"]);
  });

  it("Back keeps what was entered", async () => {
    const h = await open();
    await next(h);
    h.el.findTag("textarea")[0]!.enter("Kept");
    await next(h);
    await click(h.el.find("bts-walk-back"));
    expect(stepText(h)).toBe("Step 2 of 9");
    expect(h.el.findTag("textarea")[0]!.value).toBe("Kept");
  });

  it("keeps the draft when the modal closes", async () => {
    const h = await open();
    await next(h);
    h.el.findTag("textarea")[0]!.enter("Half done");
    h.modal.close();
    await settle();
    expect(h.drafts[h.drafts.length - 1]?.log?.gm).toBe("Half done");
  });

  it("offers a saved draft for the same session and resumes it", async () => {
    const { ctx } = await load();
    const h = await open({
      saved: {
        campaignId: ctx.campaign.id,
        savedAt: "2026-12-25T10:00:00.000Z",
        draft: { sessionPath: SESSION_2, log: { gm: "From before", recap: "" } },
      },
    });
    await click(h.el.find("bts-walk-resume"));
    await next(h);
    expect(h.el.findTag("textarea")[0]!.value).toBe("From before");
  });

  it("shows an empty state with a create option when the campaign has no sessions", async () => {
    const h = await open({ files: EMPTY_CAMPAIGN });
    expect(h.el.allText()).toMatch(/no sessions yet/i);
    await click(h.el.find("bts-walk-create-session"));
    await toReview(h);
    expect(lastDraft().createSessionNumber).toBe(1);
  });
});

describe("step forms", () => {
  it("lists the PCs as native checkboxes and records attendance", async () => {
    const h = await open();
    const boxes = h.el.findAll("bts-walk-check").flatMap((c) => c.findTag("input"));
    expect(boxes).toHaveLength(2);
    expect(boxes.every((b) => b.type === "checkbox")).toBe(true);
    await click(boxes[0]);
    await toReview(h);
    const draft = lastDraft();
    expect(draft.when?.attendees).toHaveLength(1);
    expect(draft.when?.played).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("lists secrets, ticks revealed ones and carries the rest by default", async () => {
    const h = await open();
    await next(h);
    await next(h);
    expect(stepText(h)).toBe("Step 3 of 9");
    const rows = h.el.findAll("bts-walk-secret");
    expect(rows).toHaveLength(3);
    await click(rows[0]!.find("bts-walk-revealed"));
    await toReview(h);
    expect(lastDraft().secrets).toEqual({
      revealed: ["s-7a8b9c"],
      carry: ["s-0d1e2f", "s-3a4b5c"],
    });
  });

  it("adds a new NPC row and records it", async () => {
    const h = await open();
    for (let i = 0; i < 3; i++) await next(h);
    expect(stepText(h)).toBe("Step 4 of 9");
    await click(h.el.find("bts-walk-add"));
    h.el.find("bts-walk-new-name")!.enter("Old Ketta");
    await toReview(h);
    expect(lastDraft().npcs?.added).toEqual([{ name: "Old Ketta" }]);
  });

  it("reads clearly when there are no NPCs", async () => {
    const h = await open({
      files: {
        ...EMPTY_CAMPAIGN,
        "c/sessions/S1.md":
          '---\nbts-type: session\nbts-session: 1\nbts-campaign: "[[Camp]]"\n---\n',
      },
    });
    for (let i = 0; i < 3; i++) await next(h);
    expect(h.el.allText()).toMatch(/no npcs yet/i);
  });

  it("shows the Draft button only when a provider is available, and fills the field", async () => {
    const without = await open();
    await next(without);
    expect(without.el.findByText("Draft with")).toBeUndefined();

    const h = await open({ provider: stubProvider });
    await next(h);
    await click(h.el.findByText("Draft with stub"));
    expect(h.el.findTag("textarea")[0]!.value).toBe("Drafted by the stub.");
    await toReview(h);
    expect(lastDraft().log?.gm).toBe("Drafted by the stub.");
  });
});

describe("update rows and add buttons", () => {
  it("shows only the note name on NPC and thread rows, with the purpose in aria-label", async () => {
    const h = await open();
    for (let i = 0; i < 3; i++) await next(h);
    const toggles = h.el.findAll("bts-walk-update-toggle");
    expect(toggles.length).toBeGreaterThan(0);
    const label = toggles[0]!.parent!;
    expect(label.allText()).not.toMatch(/met or changed/);
    expect(toggles[0]!.getAttribute("aria-label")).toMatch(/: met or changed$/);
    await next(h);
    const threadToggle = h.el.findAll("bts-walk-update-toggle")[0]!;
    expect(threadToggle.parent!.allText()).not.toMatch(/changed this session/);
    expect(threadToggle.getAttribute("aria-label")).toMatch(/: changed this session$/);
  });

  it("gives every add button a visible text label and a plus icon", async () => {
    const h = await open();
    const labels: string[] = [];
    for (let i = 0; i < 8; i++) {
      for (const b of h.el.findAll("bts-walk-add")) {
        labels.push(b.allText());
        expect(b.children.some((c) => c.icon === "plus")).toBe(true);
      }
      await next(h);
    }
    for (const want of ["Add event", "Add NPC", "Add thread", "Add item", "Add location"]) {
      expect(labels).toContain(want);
    }
  });

  it("offers the Draft button on NPC and thread update fields with the right kind", async () => {
    const kinds: string[] = [];
    const provider: DraftProvider = {
      id: "stub",
      isAvailable: () => true,
      draft: (req) => {
        kinds.push(req.kind);
        return Promise.resolve("Line from the stub.");
      },
    };
    const h = await open({ provider });
    for (let i = 0; i < 3; i++) await next(h);
    await click(h.el.findAll("bts-walk-update-toggle")[0]);
    await click(h.el.findByText("Draft with stub"));
    await next(h);
    await click(h.el.findAll("bts-walk-update-toggle")[0]);
    await click(h.el.findByText("Draft with stub"));
    expect(kinds).toEqual(["npc-update", "thread-update"]);
    await toReview(h);
    expect(lastDraft().npcs?.updates[0]?.note).toBe("Line from the stub.");
    expect(lastDraft().threads?.updates[0]?.note).toBe("Line from the stub.");
  });
});

describe("draft on one-line fields", () => {
  it("shows a multi-line provider draft as the single line that is stored", async () => {
    const provider: DraftProvider = {
      id: "stub",
      isAvailable: () => true,
      draft: () => Promise.resolve("First line.\nSecond line."),
    };
    const h = await open({ provider });
    for (let i = 0; i < 3; i++) await next(h);
    await click(h.el.findAll("bts-walk-update-toggle")[0]);
    await click(h.el.findByText("Draft with stub"));
    expect(h.el.findTag("textarea").some((t) => t.value === "First line. Second line.")).toBe(true);
    expect(h.el.findTag("textarea").some((t) => t.value.includes("\n"))).toBe(false);
    await toReview(h);
    expect(lastDraft().npcs?.updates[0]?.note).toBe("First line. Second line.");
  });
});

describe("review and apply", () => {
  async function reviewWithLog() {
    const h = await open();
    await next(h);
    h.el.findTag("textarea")[0]!.enter("They crossed the ford.");
    await toReview(h);
    return h;
  }

  it("renders one diff block per changed file with an include box and a count", async () => {
    const h = await reviewWithLog();
    expect(stepText(h)).toBe("Step 9 of 9");
    expect(vi.mocked(buildChangeSet)).toHaveBeenCalledTimes(1);
    const blocks = h.el.findAll("bts-walk-file");
    expect(blocks).toHaveLength(2);
    expect(blocks[0]!.findTag("input")[0]!.type).toBe("checkbox");
    expect(blocks[0]!.allText()).toMatch(/Modified/);
    expect(blocks[1]!.allText()).toMatch(/Created/);
    expect(h.el.find("bts-walk-summary")?.textContent).toBe("1 note changed, 1 created");
    const adds = blocks[0]!.findAll("is-add");
    expect(adds.length).toBeGreaterThan(0);
    expect(adds[0]!.allText()).toContain("+");
    expect(h.el.find("bts-walk-next")?.textContent).toBe("Apply");
  });

  it("applies only the included files and reports the journal", async () => {
    const h = await reviewWithLog();
    await click(h.el.findAll("bts-walk-file")[1]!.findTag("input")[0]);
    await click(h.el.find("bts-walk-next"));
    const snap = h.vault.snapshot();
    expect(snap[SESSION_2]).toContain("They crossed the ford.");
    expect(snap["campaigns/salt-road/npcs/New.md"]).toBeUndefined();
    expect(h.applied).toHaveLength(1);
    expect(notices.join(" ")).toContain(
      "Updated 1 note, created 0. Undo with the command Undo last post-session walkthrough.",
    );
    expect((h.applied[0] as { files: unknown[] }).files).toHaveLength(1);
    expect(h.drafts[h.drafts.length - 1]).toBeNull();
    expect((h.modal as unknown as { opened: boolean }).opened).toBe(false);
  });

  it("refuses a stale apply, shows a notice and rebuilds the review", async () => {
    const h = await reviewWithLog();
    const before = await h.vault.read(SESSION_2);
    await h.vault.modify(SESSION_2, before, `${before}\nEdited elsewhere.\n`);
    await click(h.el.find("bts-walk-next"));
    expect(h.applied).toHaveLength(0);
    expect(notices.join(" ")).toMatch(/Session 2.*changed while you were working/);
    expect(vi.mocked(buildChangeSet)).toHaveBeenCalledTimes(2);
    expect(stepText(h)).toBe("Step 9 of 9");
    expect((h.modal as unknown as { opened: boolean }).opened).toBe(true);
  });

  it("shows the real cause, not the stale notice, when a write fails after the pre-check", async () => {
    const h = await reviewWithLog();
    const real = h.vault.create.bind(h.vault);
    h.vault.create = () => Promise.reject(new Error("disk went away"));
    const before = h.vault.snapshot();
    await click(h.el.find("bts-walk-next"));
    h.vault.create = real;
    expect(h.vault.snapshot()).toEqual(before);
    expect(h.applied).toHaveLength(0);
    expect(notices.join(" ")).toMatch(/Could not write New.*disk went away.*Nothing was changed/);
    expect(notices.join(" ")).not.toMatch(/changed while you were working/);
    expect(vi.mocked(buildChangeSet)).toHaveBeenCalledTimes(1);
    expect((h.modal as unknown as { opened: boolean }).opened).toBe(true);
  });

  it("reads clearly when nothing changed and disables Apply", async () => {
    const h = await open();
    await toReview(h);
    expect(h.el.allText()).toMatch(/nothing to write/i);
    expect(h.el.find("bts-walk-next")?.disabled).toBe(true);
  });

  it("Back from review returns to the last input step", async () => {
    const h = await open();
    await toReview(h);
    await click(h.el.find("bts-walk-back"));
    expect(stepText(h)).toBe("Step 8 of 9");
    expect(h.el.find("bts-walk-next")?.textContent).toBe("Review");
  });
});
