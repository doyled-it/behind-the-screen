import { Modal, Notice, setIcon, type App } from "obsidian";
import { applyChangeSet, summarise, type ChangeSet, type Journal } from "../../core/edit/changes";
import type { WritableVault } from "../../core/edit/writable-vault";
import type { NoteEntry } from "../../core/note-index";
import type { CampaignContext, SessionRef } from "../../core/post-session/context";
import type { DraftProvider } from "../../core/post-session/draft-provider";
import { loadPrepContext, type PrepContext } from "../../core/pre-session/context";
import {
  PREP_KEYS,
  completedPrepSteps,
  emptyPrepDraft,
  type PrepDraft,
  type PrepDraftKey,
} from "../../core/pre-session/draft";
import type { EncounterBuilder } from "../../core/pre-session/encounter-builder";
import { buildPrepChangeSet } from "../../core/pre-session/plan";
import { PREP_STEPS } from "../../core/pre-session/steps";
import { renderReview } from "../post-session/review-view";
import { defaultPrepSession, renderPrepPicker } from "./session-picker";
import { FORMS } from "./steps";
import type { PrepStepEnv } from "./steps/types";

export interface SavedPrepDraft {
  campaignId: string;
  draft: PrepDraft;
  savedAt: string;
}

export interface PrepModalOptions {
  app: App;
  ctx: CampaignContext;
  vault: WritableVault;
  index: () => NoteEntry[];
  provider: DraftProvider;
  builder: EncounterBuilder;
  savedDraft: SavedPrepDraft | null;
  /** Save the draft, or clear it with null. */
  onDraft(draft: PrepDraft | null): Promise<void>;
  onApplied(journal: Journal): Promise<void>;
}

const REVIEW = PREP_STEPS.length;
const TOTAL = PREP_STEPS.length + 1;

function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
}

/** The pre-session walkthrough: collects a PrepDraft, shows the diffs, applies once. */
export class PrepModal extends Modal {
  private draft: PrepDraft;
  private saved: SavedPrepDraft | null;
  private prep: PrepContext | null = null;
  private index = 0;
  private review: { set: ChangeSet; included: Set<string> } | null = null;
  private busy = false;
  private done = false;

  constructor(private readonly opts: PrepModalOptions) {
    super(opts.app);
    this.draft = emptyPrepDraft(defaultPrepSession(opts.ctx)?.path ?? null);
    const saved = opts.savedDraft;
    this.saved = saved && saved.campaignId === opts.ctx.campaign.id ? saved : null;
  }

  override onOpen(): void {
    this.modalEl.addClass("bts-walk");
    this.modalEl.addClass("bts-prep");
    this.titleEl.setText("Pre-session walkthrough");
    void this.show(true);
  }

  override onClose(): void {
    if (!this.done) void this.persist();
    this.contentEl.empty();
  }

  private get session(): SessionRef | null {
    return this.opts.ctx.sessions.find((s) => s.path === this.draft.sessionPath) ?? null;
  }

  private hasContent(): boolean {
    return (
      completedPrepSteps(this.draft).length > 0 || this.draft.createSessionNumber !== undefined
    );
  }

  private async persist(): Promise<void> {
    if (this.hasContent()) await this.opts.onDraft(structuredClone(this.draft));
  }

  private async loadPrep(): Promise<void> {
    try {
      this.prep = await loadPrepContext(
        this.opts.vault,
        this.opts.index(),
        this.opts.ctx,
        this.draft.sessionPath,
      );
    } catch {
      this.prep = null;
      new Notice("Could not read the session. Your answers are kept.");
    }
  }

  private env(prep: PrepContext): PrepStepEnv {
    return {
      prep,
      ctx: this.opts.ctx,
      provider: this.opts.provider,
      builder: this.opts.builder,
      draft: this.draft,
      session: this.session,
      set: (key: PrepDraftKey, value: unknown) => {
        const store = this.draft as unknown as Record<string, unknown>;
        if (value === undefined) delete store[key];
        else store[key] = value;
      },
    };
  }

  private async go(index: number): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      this.index = index;
      if (index === REVIEW && !(await this.buildReview())) this.index = REVIEW - 1;
      await this.persist();
      await this.show(true);
    } finally {
      this.busy = false;
    }
  }

  private async buildReview(): Promise<boolean> {
    try {
      const set = await buildPrepChangeSet(this.opts.vault, this.opts.ctx, this.draft, {
        builder: this.opts.builder,
      });
      this.review = { set, included: new Set(set.changes.map((c) => c.path)) };
      return true;
    } catch {
      new Notice("Could not build the review. Your answers are kept.");
      return false;
    }
  }

  private async show(moveFocus: boolean, reload = false): Promise<void> {
    if (this.index < REVIEW && (this.prep === null || reload)) await this.loadPrep();
    const root = this.contentEl;
    root.empty();
    const shell = root.createDiv({ cls: "bts-walk-shell" });
    const title = this.renderHeader(shell);
    const body = shell.createDiv({ cls: "bts-walk-body" });
    if (this.index === REVIEW) this.renderReviewBody(body);
    else this.renderStep(body);
    this.renderFooter(shell);
    if (moveFocus) title.focus();
  }

  private renderHeader(shell: HTMLElement): HTMLElement {
    const head = shell.createDiv({ cls: "bts-walk-header" });
    const step = PREP_STEPS[this.index];
    const row = head.createDiv({ cls: "bts-walk-heading" });
    setIcon(row.createSpan({ cls: "bts-walk-icon" }), step?.icon ?? "list-checks");
    const title = row.createEl("h3", {
      cls: "bts-walk-title",
      text: step?.title ?? "Review changes",
      attr: { tabindex: "-1" },
    });
    head.createSpan({
      cls: "bts-walk-count",
      text: `Step ${this.index + 1} of ${TOTAL}`,
      attr: { role: "status" },
    });
    head.createEl("progress", {
      cls: "bts-walk-progress",
      attr: { value: this.index + 1, max: TOTAL, "aria-label": "Progress" },
    });
    head.createDiv({
      cls: "bts-walk-help",
      text: step?.help ?? "Nothing is written until you apply. Untick a file to leave it out.",
    });
    return title;
  }

  private renderStep(body: HTMLElement): void {
    const step = PREP_STEPS[this.index];
    if (!step) return;
    if (this.index === 0) this.renderPickerSection(body);
    const needsSession =
      this.draft.sessionPath === null && this.draft.createSessionNumber === undefined;
    if (this.index === 0 && needsSession) return;
    if (this.prep) FORMS[step.id](body, this.env(this.prep));
  }

  private renderPickerSection(body: HTMLElement): void {
    const saved = this.saved;
    const resumable =
      saved && saved.draft.sessionPath === this.draft.sessionPath
        ? { savedAt: saved.savedAt }
        : null;
    renderPrepPicker(body, {
      ctx: this.opts.ctx,
      draft: this.draft,
      resumable,
      choose: (path) => {
        this.draft = emptyPrepDraft(path);
        void this.show(false, true);
      },
      create: (n) => {
        this.draft = { sessionPath: null, createSessionNumber: n };
        void this.show(false, true);
      },
      resume: () => {
        if (!saved) return;
        this.draft = structuredClone(saved.draft);
        this.saved = null;
        void this.show(false, true);
      },
      discard: () => {
        this.saved = null;
        void this.opts.onDraft(null);
        void this.show(false);
      },
    });
  }

  private renderReviewBody(body: HTMLElement): void {
    const review = this.review;
    if (!review) return;
    renderReview(body, review.set, review.included, (path, on) => {
      if (on) review.included.add(path);
      else review.included.delete(path);
      void this.show(false);
    });
  }

  private renderFooter(shell: HTMLElement): void {
    const foot = shell.createDiv({ cls: "bts-walk-footer" });
    const onReview = this.index === REVIEW;
    const back = foot.createEl("button", { cls: "bts-walk-back", text: "Back" });
    back.disabled = this.index === 0;
    back.addEventListener("click", () => void this.go(this.index - 1));
    foot.createDiv({ cls: "bts-walk-spacer" });
    if (!onReview && this.index > 0) {
      const skip = foot.createEl("button", { cls: "bts-walk-skip", text: "Skip" });
      skip.addEventListener("click", () => {
        const key = this.stepKey();
        if (key && this.prep) this.env(this.prep).set(key, undefined);
        void this.go(this.index + 1);
      });
    }
    const label = onReview ? "Apply" : this.index === REVIEW - 1 ? "Review" : "Next";
    const next = foot.createEl("button", { cls: "bts-walk-next mod-cta", text: label });
    if (onReview) {
      next.disabled = (this.review?.included.size ?? 0) === 0;
      next.addEventListener("click", () => void this.apply());
    } else {
      next.disabled =
        this.index === 0 &&
        this.draft.sessionPath === null &&
        this.draft.createSessionNumber === undefined;
      next.addEventListener("click", () => void this.go(this.index + 1));
    }
  }

  private stepKey(): PrepDraftKey | null {
    const id = PREP_STEPS[this.index]?.id;
    return id && id !== "pre-brief" ? PREP_KEYS[id] : null;
  }

  private async apply(): Promise<void> {
    const review = this.review;
    if (!review || this.busy) return;
    this.busy = true;
    try {
      const chosen: ChangeSet = {
        ...review.set,
        changes: review.set.changes.filter((c) => review.included.has(c.path)),
      };
      const result = await applyChangeSet(this.opts.vault, chosen);
      if (!result.ok && result.failed) {
        new Notice(
          `Could not write ${fileName(result.failed.path)}: ${result.failed.message}. Nothing was changed.`,
        );
        return;
      }
      if (!result.ok) {
        const names = result.stale.map(fileName).join(", ");
        new Notice(`${names} changed while you were working. The review has been rebuilt.`);
        await this.buildReview();
        await this.show(false);
        return;
      }
      this.done = true;
      const { created, modified } = summarise(chosen);
      new Notice(
        `Updated ${modified} ${modified === 1 ? "note" : "notes"}, created ${created}. Undo with the command Undo last pre-session walkthrough.`,
      );
      await this.opts.onApplied(result.journal);
      await this.opts.onDraft(null);
      this.close();
    } catch (error) {
      new Notice(
        `Could not write the changes: ${error instanceof Error ? error.message : "unknown error"}`,
      );
      await this.show(false);
    } finally {
      this.busy = false;
    }
  }
}
