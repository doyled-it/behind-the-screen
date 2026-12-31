import { readFileSync } from "node:fs";
import { stringify } from "yaml";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findCampaigns } from "../../src/core/campaigns";
import { noEncounterAdvisor } from "../../src/core/encounter-builder/advisor";
import { emptyState, partyPicks, type BuilderState } from "../../src/core/encounter-builder/state";
import type { Journal } from "../../src/core/edit/changes";
import { parseNote } from "../../src/core/frontmatter";
import { buildNoteIndex } from "../../src/core/note-index";
import { buildContext } from "../../src/core/post-session/context";
import type { EncounterSpec } from "../../src/core/pre-session/encounter-builder";
import {
  EncounterBuilderModal,
  type BuilderMode,
  type SavedBuild,
} from "../../src/ui/encounter-builder/builder-modal";
import { createEncounterBuilder } from "../../src/ui/encounter-builder/encounter-builder";
import { InMemoryWritableVault } from "../helpers/in-memory-writable-vault";
import { MockEl, notices } from "../mocks/obsidian";

const fm = (data: Record<string, unknown>) => `---\n${stringify(data)}---\n`;
const SESSION = "camp/sessions/Session 1.md";

const homebrew = {
  ...(parseNote(readFileSync("fixtures/interop/fantasy-statblocks/valid/creature-full.md", "utf8"))
    .frontmatter ?? {}),
  statblock: true,
  "bts-type": "creature",
  cr: undefined,
};

function files(): Record<string, string> {
  const out: Record<string, string> = {
    "camp/Camp.md": fm({ "bts-type": "campaign", "bts-id": "camp" }),
    [SESSION]: `${fm({ "bts-type": "session", "bts-session": 1, "bts-status": "planned" })}\n# Session 1\n`,
    "camp/creatures/Bandit.md": fm({ statblock: true, "bts-type": "creature", cr: "1/8", hp: 11 }),
    "camp/creatures/Captain.md": fm({ statblock: true, "bts-type": "creature", cr: 2, hp: 52 }),
    "camp/creatures/Wyrm.md": fm({
      statblock: true,
      "bts-type": "creature",
      cr: 5,
      hp: 100,
      lair_actions: [{ name: "Tremor", desc: "The ground shakes." }],
    }),
    "camp/creatures/Mossback Beetle.md": fm(homebrew),
  };
  for (const n of ["A", "B", "C", "D"]) {
    out[`camp/pcs/${n}.md`] = fm({ "bts-type": "pc", level: 3 });
  }
  return out;
}

const settle = () => new Promise<void>((r) => setTimeout(r, 0));
const click = async (el: MockEl | undefined) => {
  if (!el) throw new Error("element not found");
  el.click();
  await settle();
};
const byLabel = (root: MockEl, label: string): MockEl | undefined => {
  const walk = (el: MockEl): MockEl | undefined => {
    if (el.getAttribute("aria-label") === label) return el;
    for (const c of el.children) {
      const hit = walk(c);
      if (hit) return hit;
    }
    return undefined;
  };
  return walk(root);
};

interface Harness {
  modal: EncounterBuilderModal;
  el: MockEl;
  vault: InMemoryWritableVault;
  drafts: (BuilderState | null)[];
  applied: Journal[];
  done: (EncounterSpec | null)[];
}

async function open(
  opts: {
    kind?: "write" | "return";
    saved?: SavedBuild | null;
    tracker?: string;
    files?: Record<string, string>;
    takenNames?: string[];
  } = {},
): Promise<Harness> {
  const vault = new InMemoryWritableVault(opts.files ?? files());
  const index = await buildNoteIndex(vault);
  const campaigns = findCampaigns(index);
  const ctx = buildContext(index, campaigns[0]!, campaigns);
  const drafts: (BuilderState | null)[] = [];
  const applied: Journal[] = [];
  const done: (EncounterSpec | null)[] = [];
  const mode: BuilderMode =
    opts.kind === "return"
      ? {
          kind: "return",
          onDone: (s) => void done.push(s),
          savedDraft: opts.saved ?? null,
          onDraft: (s) => void drafts.push(s ? structuredClone(s) : null),
        }
      : {
          kind: "write",
          vault,
          savedDraft: opts.saved ?? null,
          onDraft: (s) => {
            drafts.push(s ? structuredClone(s) : null);
            return Promise.resolve();
          },
          onApplied: (j) => {
            applied.push(j);
            return Promise.resolve();
          },
        };
  const modal = new EncounterBuilderModal({
    app: {} as never,
    ctx,
    index,
    campaigns,
    mode,
    advisor: noEncounterAdvisor,
    ...(opts.takenNames !== undefined && { takenNames: opts.takenNames }),
    ...(opts.tracker !== undefined && { trackerWarning: opts.tracker }),
  });
  modal.open();
  await settle();
  return { modal, el: modal.contentEl as unknown as MockEl, vault, drafts, applied, done };
}

const status = (h: Harness) => h.el.find("bts-enc-status")?.textContent ?? "";
async function add(h: Harness, name: string, cr?: string) {
  h.el.find("bts-enc-add-name")!.enter(name);
  if (cr !== undefined) h.el.find("bts-enc-add-cr")!.enter(cr);
  await click(h.el.find("bts-enc-add-btn"));
}
const row = (h: Harness, name: string) =>
  h.el.findAll("bts-enc-monster").find((r) => r.allText().includes(name));
const name = (h: Harness, text: string) => h.el.find("bts-enc-name")!.enter(text);
// Four characters at level 3: Low 600, Moderate 900, High 1600. Captain 450, Bandit 25.
async function bandits(h: Harness) {
  await add(h, "Captain");
  await add(h, "Bandit");
  for (let i = 0; i < 3; i++) await click(byLabel(h.el, "More Bandit"));
}

beforeEach(() => {
  notices.length = 0;
});

describe("encounter builder screen", () => {
  it("shows the budgets and says it is not rated until a creature is added", async () => {
    const h = await open();
    expect(status(h)).toContain("Not rated");
    expect(h.el.allText()).toContain("Low 600");
    expect(h.el.allText()).toContain("High 1,600");
  });

  it("updates the status line as creatures are added", async () => {
    const h = await open();
    await bandits(h);
    expect(status(h)).toBe("Low, 550 of 1,600 XP");
    expect(h.el.find("bts-enc-counts")?.textContent).toContain("5 enemies");
    expect(h.el.find("bts-enc-target")?.allText()).toContain("351 XP short");
  });

  it("says a rating needs a character with a level when the party is empty", async () => {
    const f = files();
    for (const n of ["A", "B", "C", "D"]) delete f[`camp/pcs/${n}.md`];
    const h = await open({ files: f });
    await add(h, "Captain");
    expect(status(h)).toContain("Add a character with a level to get a rating");
  });

  it("keeps the count within 1 to 99 through the stepper and the field", async () => {
    const h = await open();
    await add(h, "Bandit");
    await click(byLabel(h.el, "Fewer Bandit"));
    expect(row(h, "Bandit")!.find("bts-enc-count")!.value).toBe("1");
    row(h, "Bandit")!.find("bts-enc-count")!.enter("500");
    expect(row(h, "Bandit")!.find("bts-enc-count")!.value).toBe("99");
    expect(h.el.find("bts-enc-counts")?.textContent).toContain("99 enemies");
  });

  it("applies a dial and offers to undo it", async () => {
    const h = await open();
    await bandits(h);
    const before = status(h);
    const dials = h.el.findAll("bts-enc-dial");
    expect(dials.length).toBeGreaterThan(0);
    expect(dials[0]!.allText()).toMatch(/Now:.*After:/s);
    const apply = h.el.findAll("bts-enc-dial-apply")[0]!;
    expect(apply.getAttribute("aria-label")).toMatch(/^Apply: /);
    await click(apply);
    expect(status(h)).not.toBe(before);
    expect(h.el.find("bts-enc-undo")?.allText()).toBe("Undo change");
    await click(h.el.find("bts-enc-undo"));
    expect(status(h)).toBe(before);
    expect(h.el.find("bts-enc-undo")).toBeUndefined();
  });

  it("moves focus to Undo change after a dial, and back to the dials after undo", async () => {
    const focus = vi.spyOn(MockEl.prototype, "focus");
    const h = await open();
    await bandits(h);
    await click(h.el.findAll("bts-enc-dial-apply")[0]);
    expect(focus.mock.contexts.at(-1)).toBe(h.el.find("bts-enc-undo"));
    await click(h.el.find("bts-enc-undo"));
    expect((focus.mock.contexts.at(-1) as MockEl).textContent).toBe("Dials");
    focus.mockRestore();
  });

  it("labels an estimated CR and puts its reasons one tap away", async () => {
    const h = await open();
    await add(h, "Mossback Beetle");
    const r = row(h, "Mossback Beetle")!;
    expect(r.find("bts-enc-badge")?.textContent).toBe("Estimate");
    const why = r.find("bts-enc-why")!;
    expect(why.tag).toBe("details");
    expect(why.allText()).toContain("Why this estimate");
    expect(why.allText()).toContain("Estimated, not published");
  });

  it("states each assumption behind an estimate once", async () => {
    const h = await open();
    await add(h, "Mossback Beetle");
    const text = row(h, "Mossback Beetle")!.find("bts-enc-why")!.allText();
    const assumed = text.split("Assumed: ").length - 1;
    const distinct = new Set(text.match(/Assumed: [^.]+\./g)).size;
    expect(assumed).toBeGreaterThan(0);
    expect(assumed).toBe(distinct);
  });

  it("labels a hazard number as the DM's own", async () => {
    const h = await open();
    await add(h, "Captain");
    await click(h.el.find("bts-enc-add-condition"));
    h.el.find("bts-enc-condition-xp")!.enter("200");
    expect(h.el.allText()).toContain("your number");
    expect(status(h)).toContain("650 of");
  });

  it("shows the Initiative Tracker warning", async () => {
    const h = await open({ tracker: "Initiative Tracker sync is off." });
    expect(h.el.find("bts-enc-tracker")?.allText()).toContain("Initiative Tracker sync is off.");
  });

  it("puts vault text in as text, never as markup", async () => {
    const h = await open();
    await add(h, "<img src=x onerror=alert(1)>", "1");
    expect(row(h, "<img")?.allText()).toContain("<img src=x onerror=alert(1)>");
  });
});

describe("return mode", () => {
  it("resolves a spec that carries the build, and null on close", async () => {
    const h = await open({ kind: "return" });
    expect(h.el.find("bts-walk-session")).toBeUndefined();
    const use = h.el.find("bts-walk-next")!;
    expect(use.textContent).toBe("Use this encounter");
    expect(use.disabled).toBe(true);
    await bandits(h);
    expect(use.disabled).toBe(true);
    name(h, "Ford ambush");
    await settle();
    expect(h.el.find("bts-walk-next")!.disabled).toBe(false);
    await click(h.el.find("bts-walk-next"));
    expect(h.done).toHaveLength(1);
    const spec = h.done[0]!;
    expect(spec.name).toBe("Ford ambush");
    expect(spec.creatures).toEqual([
      { name: "Captain", count: 1 },
      { name: "Bandit", count: 4 },
    ]);
    expect(spec.build).toBeDefined();
    h.modal.close();
    expect(h.done).toHaveLength(1);

    const g = await open({ kind: "return" });
    g.modal.close();
    expect(g.done).toEqual([null]);
  });
});

describe("write mode", () => {
  async function toReview(h: Harness) {
    await bandits(h);
    name(h, "Ford ambush");
    await click(h.el.find("bts-walk-next"));
  }

  it("reviews, writes the note and the session link, and returns a journal", async () => {
    const h = await open();
    await toReview(h);
    expect(h.el.allText()).toContain("camp/encounters/Ford ambush.md");
    expect(await h.vault.listFiles()).not.toContain("camp/encounters/Ford ambush.md");
    await click(h.el.find("bts-walk-next"));
    const note = await h.vault.read("camp/encounters/Ford ambush.md");
    expect(note).toContain("bts-xp: 550");
    expect(note).toContain("{creature: Bandit, xp: 25}");
    expect(await h.vault.read(SESSION)).toContain("bts-encounters");
    expect(h.applied).toHaveLength(1);
    expect(h.applied[0]!.files.length).toBe(2);
    expect(h.drafts.at(-1)).toBeNull();
    expect((h.modal as unknown as { opened: boolean }).opened).toBe(false);
  });

  it("rebuilds the review without writing when the session changed meanwhile", async () => {
    const h = await open();
    await toReview(h);
    await h.vault.modify(SESSION, await h.vault.read(SESSION), "# Edited elsewhere\n");
    await click(h.el.find("bts-walk-next"));
    expect(notices.join(" ")).toContain("changed while you were working");
    expect(await h.vault.listFiles()).not.toContain("camp/encounters/Ford ambush.md");
    expect(h.applied).toHaveLength(0);
    expect((h.modal as unknown as { opened: boolean }).opened).toBe(true);
    expect(h.el.allText()).toContain("Edited elsewhere");
  });

  it("keeps the draft when closed, and offers it again", async () => {
    const h = await open();
    await bandits(h);
    name(h, "Ford ambush");
    h.modal.close();
    await settle();
    const saved = h.drafts.at(-1)!;
    expect(saved.name).toBe("Ford ambush");
    expect(saved.monsters).toHaveLength(2);

    const g = await open({
      saved: { campaignId: "camp", state: saved, savedAt: "2026-12-31T00:00:00Z" },
    });
    expect(g.el.find("bts-enc-resume")).toBeDefined();
    await click(g.el.find("bts-enc-resume-btn"));
    expect(g.el.find("bts-enc-name")!.value).toBe("Ford ambush");
    expect(status(g)).toBe("Low, 550 of 1,600 XP");
  });

  it("saves nothing when closed with nothing entered", async () => {
    const h = await open();
    h.modal.close();
    await settle();
    expect(h.drafts).toHaveLength(0);
  });

  it("resumes a draft that names a missing creature, with a warning, and does not crash", async () => {
    const state = emptyState(partyPicks([{ name: "A", level: 3 }]), null);
    state.name = "Old build";
    state.monsters = [
      { name: "Bandit", count: 2 },
      { name: "Renamed Creature", count: 1 },
    ];
    const h = await open({
      saved: { campaignId: "camp", state, savedAt: "2026-12-31T00:00:00Z" },
    });
    await click(h.el.find("bts-enc-resume-btn"));
    expect(h.el.find("bts-enc-missing")?.allText()).toContain("Renamed Creature");
    expect(status(h)).toContain("of");
  });

  it("discards a saved draft", async () => {
    const state = emptyState([], null);
    state.name = "Old";
    const h = await open({ saved: { campaignId: "camp", state, savedAt: "x" } });
    await click(h.el.find("bts-enc-discard-btn"));
    expect(h.drafts.at(-1)).toBeNull();
    expect(h.el.find("bts-enc-resume")).toBeUndefined();
  });
});

describe("createEncounterBuilder", () => {
  it("has the plugin id and label, and rates a spec", async () => {
    const vault = new InMemoryWritableVault(files());
    const index = await buildNoteIndex(vault);
    const campaigns = findCampaigns(index);
    const builder = createEncounterBuilder({
      app: {} as never,
      index: () => index,
      campaigns: () => campaigns,
      activeCampaign: () => campaigns[0] ?? null,
      trackerWarning: () => Promise.resolve(undefined),
      advisor: () => noEncounterAdvisor,
    });
    expect(builder.id).toBe("behind-the-screen");
    expect(builder.label).toBe("Open encounter builder");
    expect(builder.isAvailable()).toBe(true);
    const rating = await builder.rate(
      { name: "x", creatures: [{ name: "Captain", count: 1 }] },
      { campaign: campaigns[0]!.name },
    );
    expect(rating?.xp).toBe(450);
  });

  it("resolves null when no campaign is active", async () => {
    const builder = createEncounterBuilder({
      app: {} as never,
      index: () => [],
      campaigns: () => [],
      activeCampaign: () => null,
      trackerWarning: () => Promise.resolve(undefined),
      advisor: () => noEncounterAdvisor,
    });
    const spec = await builder.build({
      campaign: "x",
      session: { number: 1, name: "" },
      creatureNames: [],
    });
    expect(spec).toBeNull();
    expect(await builder.rate({ name: "x", creatures: [] }, { campaign: "x" })).toBeNull();
  });
});

describe("a name the campaign already uses", () => {
  const taken = () => ({
    ...files(),
    "camp/encounters/Old Ford.md": fm({ "bts-type": "encounter" }),
  });
  const next = (h: Harness) => h.el.find("bts-walk-next")!;

  it("is refused inside pre-session, where the old note would replace the build", async () => {
    const h = await open({ kind: "return", files: taken() });
    await add(h, "Captain");
    name(h, "old ford");
    expect(next(h).disabled).toBe(true);
    expect(h.el.find("bts-enc-footer-hint")?.textContent).toBe(
      "The campaign already has an encounter with this name.",
    );
    name(h, "New Ford");
    expect(next(h).disabled).toBe(false);
  });

  it("is numbered by the builder's own review, which can go ahead", async () => {
    const h = await open({ files: taken() });
    await add(h, "Captain");
    name(h, "old ford");
    expect(next(h).disabled).toBe(false);
    await click(next(h));
    expect(h.el.allText()).toContain("camp/encounters/old ford 2.md");
  });
});

describe("how the screen reads", () => {
  const headings = (h: Harness) => h.el.findAll("bts-enc-heading").map((e) => e.textContent ?? "");

  it("puts the creatures first and the details last", async () => {
    const h = await open();
    expect(headings(h)).toEqual(["Creatures", "Dials", "Details"]);
    const text = h.el.allText();
    const at = ["Party: 4 of 4", "Environment and hazards", "Encounter name"].map((t) =>
      text.indexOf(t),
    );
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[0]).toBeGreaterThan(-1);
  });

  it("with no creature, shows the budgets and the aim without a shortfall or drivers", async () => {
    const h = await open();
    const read = h.el.find("bts-enc-read")!.allText();
    expect(read).toContain("Aim: High, 901 to 1,600 XP.");
    expect(read).not.toContain("short");
    expect(read).not.toContain("What drives this");
    expect(read).not.toContain("0 enemies");
    expect(read).not.toContain("Add a character");
    expect(read).toContain("About these numbers");
  });

  it("does not repeat a session's number when its note is named after it", async () => {
    const h = await open();
    const labels = h.el.find("bts-enc-session")!.allText();
    expect(labels).toContain("Session 1");
    expect(labels).not.toContain("Session 1: Session 1");
  });

  it("offers a lair setting only to a creature with lair actions", async () => {
    const h = await open();
    await add(h, "Captain");
    await add(h, "Wyrm");
    expect(row(h, "Captain")!.find("bts-enc-adjust")!.allText()).not.toContain("lair");
    expect(row(h, "Wyrm")!.find("bts-enc-adjust")!.allText()).toContain("HP and lair");
  });
});

describe("review fixes on the screen", () => {
  const saved = (state: BuilderState): SavedBuild => ({
    campaignId: "camp",
    state,
    savedAt: "2026-12-31T00:00:00Z",
  });
  const named = (title: string, party = partyPicks([{ name: "A", level: 3 }])): BuilderState => {
    const s = emptyState(party, null);
    s.name = title;
    s.monsters = [{ name: "Bandit", count: 2 }];
    return s;
  };

  it("F5 refuses a name another new encounter in the walkthrough already has", async () => {
    const h = await open({ kind: "return", takenNames: ["Ambush"] });
    await add(h, "Captain");
    name(h, "ambush");
    expect(h.el.find("bts-walk-next")!.disabled).toBe(true);
    expect(h.el.find("bts-enc-footer-hint")?.textContent).toContain("already has an encounter");
    name(h, "Other");
    expect(h.el.find("bts-walk-next")!.disabled).toBe(false);
  });

  it("F6 shows only the banner while a saved build waits, and closing leaves it alone", async () => {
    const h = await open({ saved: saved(named("Old")) });
    expect(h.el.find("bts-enc-resume")).toBeDefined();
    expect(h.el.find("bts-enc-name")).toBeUndefined();
    expect(h.el.find("bts-enc-add-name")).toBeUndefined();
    expect(h.el.find("bts-walk-next")).toBeUndefined();
    expect(h.el.find("bts-enc-discard-btn")?.allText()).toContain("Discard and start new");
    h.modal.close();
    await settle();
    expect(h.drafts).toHaveLength(0);
  });

  it("F6 shows the form after Discard and start new, and clears the saved build", async () => {
    const h = await open({ saved: saved(named("Old")) });
    await click(h.el.find("bts-enc-discard-btn"));
    expect(h.drafts.at(-1)).toBeNull();
    expect(h.el.find("bts-enc-name")).toBeDefined();
    expect(h.el.find("bts-enc-resume")).toBeUndefined();
  });

  it("F7 keeps a cancelled pre-session build and offers it again, until it is used", async () => {
    const h = await open({ kind: "return" });
    await bandits(h);
    name(h, "Ford ambush");
    h.modal.close();
    expect(h.done).toEqual([null]);
    const kept = h.drafts.at(-1)!;
    expect(kept.name).toBe("Ford ambush");

    const g = await open({ kind: "return", saved: saved(kept) });
    expect(g.el.find("bts-enc-resume")).toBeDefined();
    expect(g.el.find("bts-enc-name")).toBeUndefined();
    g.modal.close();
    expect(g.drafts).toHaveLength(0);

    const u = await open({ kind: "return", saved: saved(kept) });
    await click(u.el.find("bts-enc-resume-btn"));
    await click(u.el.find("bts-walk-next"));
    expect(u.done[0]?.name).toBe("Ford ambush");
    expect(u.drafts.at(-1)).toBeNull();
  });

  it("F7 createEncounterBuilder offers a closed build again for the same session only", async () => {
    const vault = new InMemoryWritableVault(files());
    const index = await buildNoteIndex(vault);
    const campaigns = findCampaigns(index);
    const builder = createEncounterBuilder({
      app: {} as never,
      index: () => index,
      campaigns: () => campaigns,
      activeCampaign: () => campaigns[0] ?? null,
      trackerWarning: () => Promise.resolve(undefined),
      advisor: () => noEncounterAdvisor,
    });
    const spy = vi.spyOn(EncounterBuilderModal.prototype, "open");
    const request = (n: number) => ({
      campaign: "camp",
      session: { number: n, name: `Session ${n}` },
      creatureNames: [],
    });
    const modalAt = (i: number) => spy.mock.contexts[i] as EncounterBuilderModal;
    const first = builder.build(request(1));
    await settle();
    const m1 = modalAt(0);
    const el1 = m1.contentEl as unknown as MockEl;
    el1.find("bts-enc-add-name")!.enter("Captain");
    await click(el1.find("bts-enc-add-btn"));
    m1.close();
    expect(await first).toBeNull();

    const second = builder.build(request(1));
    await settle();
    const el2 = modalAt(1).contentEl as unknown as MockEl;
    expect(el2.find("bts-enc-resume")).toBeDefined();
    modalAt(1).close();
    await second;

    const other = builder.build(request(2));
    await settle();
    expect((modalAt(2).contentEl as unknown as MockEl).find("bts-enc-resume")).toBeUndefined();
    modalAt(2).close();
    await other;
    spy.mockRestore();
  });

  it("F8 resumes with current levels, new characters, and no one who is gone", async () => {
    const state = named("Old", [
      { name: "A", level: 2, in: false },
      { name: "B", level: 2, in: true },
      { name: "Gone", level: 2, in: true },
      { name: "Guest", level: 4, in: true, guest: true },
    ]);
    const f = files();
    f["camp/pcs/E.md"] = fm({ "bts-type": "pc", level: 3 });
    const h = await open({ files: f, saved: saved(state) });
    await click(h.el.find("bts-enc-resume-btn"));
    // A is still out, B, C, D, E and the guest are in, Gone is dropped: 5 of 6.
    expect(h.el.allText()).toContain("Party: 5 of 6 in the fight");
    expect(h.el.allText()).not.toContain("Gone");
  });

  it("F10 does not say On target or Lands on target when an XP is unknown", async () => {
    const h = await open();
    await add(h, "Captain");
    await click(byLabel(h.el, "More Captain"));
    await click(byLabel(h.el, "More Captain")); // 3 x 450 = 1,350, inside the window
    expect(h.el.find("bts-enc-target")?.allText()).toContain("On target");
    await add(h, "Mystery");
    const target = h.el.find("bts-enc-target")?.allText() ?? "";
    expect(target).toContain("At least 1,350 XP, cannot tell yet");
    expect(target).not.toContain("On target");
    expect(h.el.allText()).not.toContain("Lands on target");
  });

  it("N2 clears the saved build when a resumed one is emptied and closed", async () => {
    const h = await open({ saved: saved(named("Old")) });
    await click(h.el.find("bts-enc-resume-btn"));
    name(h, "");
    await click(byLabel(h.el, "Remove Bandit"));
    h.modal.close();
    await settle();
    expect(h.drafts.at(-1)).toBeNull();
  });

  it("N3 does not claim a typed CR when only the lair XP was typed", async () => {
    const f = files();
    f["camp/creatures/Shade.md"] = fm({
      statblock: true,
      "bts-type": "creature",
      lair_actions: [{ name: "Dark", desc: "It gets dark." }],
    });
    const h = await open({
      files: f,
      saved: saved({
        ...named("Lair"),
        monsters: [{ name: "Shade", count: 1, inLair: true, lairXp: 500 }],
      }),
    });
    await click(h.el.find("bts-enc-resume-btn"));
    const text = row(h, "Shade")!.allText();
    expect(text).toContain("Your XP, lair");
    expect(text).toContain("500 XP each");
    expect(text).not.toContain("Your CR");
  });

  it("M3 leaves the session link out when the new note is unticked", async () => {
    const h = await open();
    await bandits(h);
    name(h, "Ford ambush");
    await click(h.el.find("bts-walk-next"));
    const files = h.el.findAll("bts-walk-file");
    expect(files.length).toBe(2);
    const note = files.find((b) => b.allText().includes("encounters/"))!;
    await click(note.findTag("input")[0]);
    await click(h.el.find("bts-walk-next"));
    expect(await h.vault.read(SESSION)).not.toContain("bts-encounters");
  });

  it("M5 keeps a build that has only a hazard or notes", async () => {
    const h = await open();
    await click(h.el.find("bts-enc-add-condition"));
    h.el.find("bts-enc-condition-name")!.enter("Rotten bridge");
    h.modal.close();
    await settle();
    expect(h.drafts.at(-1)?.conditions[0]?.name).toBe("Rotten bridge");
  });

  it("M7 warns when two creature notes share a name and says which is used", async () => {
    const f = files();
    f["camp/old/Bandit.md"] = fm({ statblock: true, "bts-type": "creature", cr: 1, hp: 30 });
    const h = await open({ files: f });
    const text = h.el.find("bts-enc-duplicates")?.allText() ?? "";
    expect(text).toContain("Bandit");
    expect(text).toContain("camp/creatures/Bandit.md");
  });
});
