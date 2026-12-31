import { Modal, Notice, setIcon } from "obsidian";
import type { ChangeSet } from "../../core/edit/changes";
import type { WritableVault } from "../../core/edit/writable-vault";
import { specOf } from "../../core/encounter-builder/builder-rating";
import {
  creatureCatalog,
  findInCatalog,
  type CatalogCreature,
} from "../../core/encounter-builder/catalog";
import { suggestDials, type Dial } from "../../core/encounter-builder/dials";
import { buildEncounterChangeSet } from "../../core/encounter-builder/output";
import { readBuild, type BuildRead } from "../../core/encounter-builder/read";
import {
  emptyState,
  partyFromContext,
  type BuilderState,
} from "../../core/encounter-builder/state";
import { samePath, uniquePath } from "../../core/post-session/skeletons";
import { encounterFolder } from "../../core/pre-session/plan";
import { renderReview } from "../post-session/review-view";
import { defaultPrepSession } from "../pre-session/session-picker";
import { renderDetails, renderConditions, renderParty } from "./context-view";
import { renderDials } from "./dials-view";
import { renderAddForm, renderMonsters } from "./monsters-view";
import { renderRead, statusText, type ReadParts } from "./read-view";
import { applyReview } from "./apply-flow";
import {
  usable,
  type BuilderModalOptions,
  type BuilderMode,
  type SavedBuild,
} from "./builder-types";
import { renderNotices } from "./notices-view";
import { OpenMemory } from "./ui-kit";

export type { BuilderModalOptions, BuilderMode, SavedBuild };

let uid = 0;

/** The encounter builder: one screen with a live read, then a review in write mode. */
export class EncounterBuilderModal extends Modal {
  private state: BuilderState;
  private readonly catalog: CatalogCreature[];
  private saved: BuilderState | null;
  private missing: string[] = [];
  private step: "edit" | "review" = "edit";
  private review: { set: ChangeSet; included: Set<string> } | null = null;
  private read: BuildRead;
  private undo: { title: string; prev: BuilderState } | null = null;
  private ideas = { busy: false, lines: [] as string[] };
  private busy = false;
  private done = false;
  private readonly open_ = new OpenMemory();
  private readonly id = String(++uid);
  private parts: (ReadParts & { dials: HTMLElement; notices: HTMLElement }) | null = null;
  private paintRows: ((r: BuildRead) => void) | null = null;
  private footer: { next: HTMLButtonElement; hint: HTMLElement } | null = null;
  private ideasBtn: HTMLElement | null = null;
  private monstersEl: HTMLElement | null = null;
  private addInput: HTMLInputElement | null = null;

  constructor(private readonly opts: BuilderModalOptions) {
    super(opts.app);
    this.catalog = creatureCatalog(opts.index, opts.ctx.campaign, opts.campaigns);
    const write = opts.mode.kind === "write";
    this.state = emptyState(
      partyFromContext(opts.ctx),
      write ? (defaultPrepSession(opts.ctx)?.path ?? null) : null,
    );
    this.saved =
      opts.mode.kind === "write" ? usable(opts.mode.savedDraft, opts.ctx.campaign.id) : null;
    this.read = readBuild(this.state, this.catalog);
  }

  override onOpen(): void {
    this.modalEl.addClass("bts-walk");
    this.modalEl.addClass("bts-enc");
    this.titleEl.setText("Encounter builder");
    this.show(true);
  }

  override onClose(): void {
    const { mode } = this.opts;
    if (!this.done) {
      if (mode.kind === "write") void this.persist(mode);
      else mode.onDone(null);
    }
    this.contentEl.empty();
  }

  private get canProceed(): boolean {
    return this.state.name.trim() !== "" && this.state.monsters.length > 0 && !this.nameTaken;
  }

  /**
   * Pre-session links an encounter that already has the name and ignores the build, so that name
   * is refused there. The builder's own review numbers it instead.
   */
  private get nameTaken(): boolean {
    const name = this.state.name.trim();
    if (this.opts.mode.kind !== "return" || name === "") return false;
    const path = uniquePath(encounterFolder(this.opts.ctx), name, new Set());
    return samePath(path, this.opts.ctx.allPaths) !== undefined;
  }

  private async persist(mode: Extract<BuilderMode, { kind: "write" }>): Promise<void> {
    if (this.state.name.trim() !== "" || this.state.monsters.length > 0) {
      await mode.onDraft(structuredClone(this.state));
    }
  }

  private show(moveFocus: boolean): void {
    const root = this.contentEl;
    root.empty();
    const shell = root.createDiv({ cls: "bts-walk-shell" });
    const head = shell.createDiv({ cls: "bts-walk-header" });
    const row = head.createDiv({ cls: "bts-walk-heading" });
    const onReview = this.step === "review";
    setIcon(
      row.createSpan({ cls: "bts-walk-icon", attr: { "aria-hidden": "true" } }),
      onReview ? "list-checks" : "swords",
    );
    const title = row.createEl("h3", {
      cls: "bts-walk-title",
      text: onReview ? "Review changes" : "Build an encounter",
      attr: { tabindex: "-1" },
    });
    head.createDiv({
      cls: "bts-walk-help",
      text: onReview
        ? "Nothing is written until you apply. Untick a file to leave it out."
        : "Aim for a fight that is hard but not overwhelming. The read updates as you edit.",
    });
    const body = shell.createDiv({ cls: "bts-walk-body bts-enc-body" });
    if (onReview) this.renderReviewBody(body);
    else this.renderEdit(body);
    this.renderFooter(shell);
    if (moveFocus) title.focus();
  }

  private renderEdit(body: HTMLElement): void {
    const notices = body.createDiv({ cls: "bts-enc-notices" });
    const grid = body.createDiv({ cls: "bts-enc-grid" });

    const side = grid.createDiv({
      cls: "bts-enc-side bts-enc-read",
      attr: { role: "region", "aria-label": "How hard this fight reads" },
    });
    const topWrap = side.createDiv({ cls: "bts-enc-read-top" });
    const status = topWrap.createDiv({ cls: "bts-enc-status", attr: { role: "status" } });
    const top = topWrap.createDiv();
    const more = side.createDiv({ cls: "bts-enc-read-more" });

    const main = grid.createDiv({ cls: "bts-enc-main" });
    const ctxEnv = { state: this.state, open: this.open_, edited: () => this.edited() };
    const sessions =
      this.opts.mode.kind === "write"
        ? this.opts.ctx.sessions.map((s) => ({
            path: s.path,
            label: s.name === `Session ${s.number}` ? s.name : `Session ${s.number}: ${s.name}`,
          }))
        : null;
    const monsters = main.createDiv({ cls: "bts-enc-section" });
    monsters.createEl("h3", { cls: "bts-enc-heading", text: "Creatures" });
    this.monstersEl = monsters.createDiv({ cls: "bts-enc-monsters" });
    const monstersEnv = {
      state: this.state,
      catalog: this.catalog,
      open: this.open_,
      edited: () => this.edited(),
      listChanged: (focus: "add" | "keep") => this.listChanged(focus),
      read: () => this.read,
    };
    this.paintRows = renderMonsters(this.monstersEl, monstersEnv);
    this.addInput = renderAddForm(monsters, monstersEnv, this.id);

    const dials = main.createDiv({ cls: "bts-enc-section bts-enc-dials" });
    const parties = main.createDiv({ cls: "bts-enc-section" });
    renderParty(parties, ctxEnv);
    renderConditions(parties, ctxEnv);

    const details = main.createDiv({ cls: "bts-enc-section" });
    details.createEl("h3", { cls: "bts-enc-heading", text: "Details" });
    renderDetails(details, ctxEnv, sessions);

    this.parts = { status, top, more, dials, notices };
    this.renderNotices();
    this.recompute(null);
  }

  private renderNotices(): void {
    const el = this.parts?.notices;
    if (!el) return;
    renderNotices(el, {
      tracker: this.opts.trackerWarning,
      missing: this.missing,
      saved: this.saved,
      resume: (saved) => this.resume(saved),
      discard: () => this.discard(),
    });
  }

  private resume(saved: BuilderState): void {
    const next = structuredClone(saved);
    if (
      next.sessionPath !== null &&
      !this.opts.ctx.sessions.some((s) => s.path === next.sessionPath)
    ) {
      next.sessionPath = null;
    }
    this.missing = next.monsters
      .filter((m) => findInCatalog(this.catalog, m.name) === undefined && !m.cr?.trim())
      .map((m) => m.name);
    this.state = next;
    this.saved = null;
    this.undo = null;
    this.read = readBuild(this.state, this.catalog);
    this.show(false);
    this.addInput?.focus();
  }

  private discard(): void {
    this.saved = null;
    if (this.opts.mode.kind === "write") void this.opts.mode.onDraft(null);
    this.renderNotices();
    this.addInput?.focus();
  }

  /** A value changed in a field. Redraw the read and dials; the rows keep their focus. */
  private edited(): void {
    this.undo = null;
    this.recompute(null);
  }

  private listChanged(focus: "add" | "keep"): void {
    this.undo = null;
    if (this.monstersEl && this.state) {
      this.monstersEl.empty();
      this.paintRows = renderMonsters(this.monstersEl, {
        state: this.state,
        catalog: this.catalog,
        open: this.open_,
        edited: () => this.edited(),
        listChanged: (f) => this.listChanged(f),
        read: () => this.read,
      });
    }
    this.recompute(null);
    if (focus === "add") this.addInput?.focus();
  }

  private recompute(focus: "undo" | "heading" | null): void {
    this.read = readBuild(this.state, this.catalog);
    const parts = this.parts;
    if (!parts) return;
    renderRead(parts, this.read, this.state.aim, this.open_, this.read.rating.attribution);
    this.paintRows?.(this.read);
    this.renderDialSection(focus);
    this.updateFooter();
  }

  private renderDialSection(focus: "undo" | "heading" | null): void {
    const el = this.parts?.dials;
    if (!el) return;
    const dials = suggestDials(this.state, this.catalog);
    const { advisor } = this.opts;
    const empty =
      this.read.rating.party.size === 0
        ? "Add a character with a level to see suggestions."
        : this.state.monsters.length === 0
          ? "Add a creature to see suggestions."
          : "No change fits right now.";
    const handles = renderDials(el, dials, {
      undo: this.undo,
      empty,
      apply: (d) => this.applyDial(d),
      undoLast: () => this.undoDial(),
      ideas: advisor.isAvailable()
        ? {
            label: `Ask ${advisor.id} for ideas`,
            busy: this.ideas.busy,
            lines: this.ideas.lines,
            run: () => void this.askAdvisor(),
          }
        : null,
    });
    this.ideasBtn = handles.ideas;
    if (focus === "undo") (handles.undo ?? handles.heading).focus();
    if (focus === "heading") handles.heading.focus();
  }

  private applyDial(dial: Dial): void {
    this.undo = { title: dial.title, prev: structuredClone(this.state) };
    this.state = structuredClone(dial.next);
    this.show(false);
    this.recompute("undo");
  }

  private undoDial(): void {
    if (!this.undo) return;
    this.state = this.undo.prev;
    this.undo = null;
    this.show(false);
    this.recompute("heading");
  }

  private async askAdvisor(): Promise<void> {
    const { advisor, ctx } = this.opts;
    this.ideas = { busy: true, lines: [] };
    this.renderDialSection(null);
    try {
      const names = this.state.monsters.map((m) => `${m.count} ${m.name}`).join(", ");
      const lines = await advisor.suggest({
        campaign: ctx.campaign.name,
        summary: `${statusText(this.read)}. ${names}`,
      });
      this.ideas = { busy: false, lines };
    } catch {
      this.ideas = { busy: false, lines: [] };
      new Notice("Could not get suggestions. Your encounter is unchanged.");
    }
    this.renderDialSection(null);
    this.ideasBtn?.focus();
  }

  private renderReviewBody(body: HTMLElement): void {
    const review = this.review;
    if (!review) return;
    renderReview(body, review.set, review.included, (path, on) => {
      if (on) review.included.add(path);
      else review.included.delete(path);
      this.show(false);
    });
  }

  private renderFooter(shell: HTMLElement): void {
    const foot = shell.createDiv({ cls: "bts-walk-footer" });
    const write = this.opts.mode.kind === "write";
    if (this.step === "review") {
      const back = foot.createEl("button", { cls: "bts-walk-back", text: "Back" });
      back.addEventListener("click", () => {
        this.step = "edit";
        this.show(true);
      });
      foot.createDiv({ cls: "bts-walk-spacer" });
      const apply = foot.createEl("button", { cls: "bts-walk-next mod-cta", text: "Apply" });
      apply.disabled = (this.review?.included.size ?? 0) === 0;
      apply.addEventListener("click", () => void this.apply());
      return;
    }
    const cancel = foot.createEl("button", { cls: "bts-walk-cancel", text: "Cancel" });
    cancel.addEventListener("click", () => this.close());
    foot.createDiv({ cls: "bts-walk-spacer" });
    const hint = foot.createDiv({
      cls: "bts-enc-footer-hint",
      attr: { id: `bts-enc-hint-${this.id}` },
    });
    const next = foot.createEl("button", {
      cls: "bts-walk-next mod-cta",
      text: write ? "Review" : "Use this encounter",
      attr: { "aria-describedby": `bts-enc-hint-${this.id}` },
    });
    next.addEventListener("click", () => void this.proceed());
    this.footer = { next, hint };
    this.updateFooter();
  }

  private updateFooter(): void {
    if (!this.footer) return;
    const ok = this.canProceed;
    this.footer.next.disabled = !ok;
    const why = this.nameTaken
      ? "The campaign already has an encounter with this name."
      : "Add a name and a creature to continue.";
    this.footer.hint.setText(ok ? "" : why);
  }

  private async proceed(): Promise<void> {
    if (!this.canProceed || this.busy) return;
    const { mode } = this.opts;
    if (mode.kind === "return") {
      this.done = true;
      const spec = specOf(this.state);
      spec.name = spec.name.trim();
      mode.onDone(spec);
      this.close();
      return;
    }
    this.busy = true;
    try {
      if (!(await this.buildReview(mode.vault))) return;
      this.step = "review";
      await this.persist(mode);
      this.show(true);
    } finally {
      this.busy = false;
    }
  }

  private async buildReview(vault: WritableVault): Promise<boolean> {
    try {
      const extra = this.opts.trackerWarning ? [this.opts.trackerWarning] : [];
      const set = await buildEncounterChangeSet(
        vault,
        this.opts.ctx,
        this.state,
        this.catalog,
        extra,
      );
      this.review = { set, included: new Set(set.changes.map((c) => c.path)) };
      return true;
    } catch {
      new Notice("Could not build the review. Your encounter is kept.");
      return false;
    }
  }

  private async apply(): Promise<void> {
    const review = this.review;
    const { mode } = this.opts;
    if (!review || mode.kind !== "write" || this.busy) return;
    this.busy = true;
    try {
      const outcome = await applyReview(mode, review);
      if (outcome === "applied") {
        this.done = true;
        this.close();
      } else if (outcome === "stale") {
        await this.buildReview(mode.vault);
        this.show(true);
      } else if (outcome === "error") {
        this.show(false);
      }
    } finally {
      this.busy = false;
    }
  }
}
