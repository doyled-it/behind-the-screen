import { Modal, Notice, setIcon, type App } from "obsidian";
import { applyChangeSet, summarise, type ChangeSet, type Journal } from "../../core/edit/changes";
import type { WritableVault } from "../../core/edit/writable-vault";
import type { CampaignContext, SessionRef } from "../../core/post-session/context";
import { completedSteps, emptyDraft, type Draft } from "../../core/post-session/draft";
import type { DraftProvider } from "../../core/post-session/draft-provider";
import { defaultSession } from "../../core/post-session/pick-session";
import { buildChangeSet } from "../../core/post-session/plan";
import { STEPS } from "../../core/post-session/steps";
import { renderReview } from "./review-view";
import { FORMS } from "./steps";
import { renderPicker } from "./steps/session-picker";
import type { StepEnv, StepKey } from "./steps/types";

export interface SavedDraft {
  campaignId: string;
  draft: Draft;
  savedAt: string;
}

export interface WalkthroughOptions {
  app: App;
  ctx: CampaignContext;
  vault: WritableVault;
  provider: DraftProvider;
  savedDraft: SavedDraft | null;
  /** Save the draft, or clear it with null. */
  onDraft(draft: Draft | null): Promise<void>;
  onApplied(journal: Journal): Promise<void>;
}

const REVIEW = STEPS.length;
const TOTAL = STEPS.length + 1;

function fileName(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1);
  return base.replace(/\.md$/i, "");
}

/** The post-session walkthrough: collects a Draft, shows the diffs, applies once. */
export class WalkthroughModal extends Modal {
  private draft: Draft;
  private saved: SavedDraft | null;
  private index = 0;
  private sessionText: string | null = null;
  private review: { set: ChangeSet; included: Set<string> } | null = null;
  private busy = false;
  private done = false;

  constructor(private readonly opts: WalkthroughOptions) {
    super(opts.app);
    this.draft = emptyDraft(defaultSession(opts.ctx)?.path ?? null);
    const saved = opts.savedDraft;
    this.saved = saved && saved.campaignId === opts.ctx.campaign.id ? saved : null;
  }

  override onOpen(): void {
    this.modalEl.addClass("bts-walk");
    this.titleEl.setText("Post-session walkthrough");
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
    return completedSteps(this.draft).length > 0 || this.draft.createSessionNumber !== undefined;
  }

  private async persist(): Promise<void> {
    if (this.hasContent()) await this.opts.onDraft(structuredClone(this.draft));
  }

  private async loadSession(): Promise<void> {
    const path = this.draft.sessionPath;
    this.sessionText = null;
    if (!path) return;
    try {
      this.sessionText = await this.opts.vault.read(path);
    } catch {
      this.sessionText = null;
    }
  }

  private env(): StepEnv {
    return {
      ctx: this.opts.ctx,
      provider: this.opts.provider,
      draft: this.draft,
      session: this.session,
      sessionText: this.sessionText,
      set: (key: StepKey, value: unknown) => {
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
      const set = await buildChangeSet(this.opts.vault, this.opts.ctx, this.draft);
      this.review = { set, included: new Set(set.changes.map((c) => c.path)) };
      return true;
    } catch {
      new Notice("Could not build the review. Your answers are kept.");
      return false;
    }
  }

  private async show(moveFocus: boolean): Promise<void> {
    if (this.index < REVIEW && this.sessionText === null) await this.loadSession();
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
    const step = STEPS[this.index];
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
    const step = STEPS[this.index];
    if (!step) return;
    if (this.index === 0) this.renderPickerSection(body);
    const needsSession =
      this.draft.sessionPath === null && this.draft.createSessionNumber === undefined;
    if (this.index === 0 && needsSession) return;
    FORMS[step.id](body, this.env());
  }

  private renderPickerSection(body: HTMLElement): void {
    const saved = this.saved;
    const resumable =
      saved && saved.draft.sessionPath === this.draft.sessionPath
        ? { draft: saved.draft, savedAt: saved.savedAt }
        : null;
    renderPicker(body, {
      ctx: this.opts.ctx,
      draft: this.draft,
      resumable,
      choose: (path) => void this.pickSession(path),
      create: (n) => {
        this.draft = { sessionPath: null, createSessionNumber: n };
        void this.show(false);
      },
      resume: () => {
        if (!saved) return;
        this.draft = structuredClone(saved.draft);
        this.saved = null;
        this.sessionText = null;
        void this.show(false);
      },
      discard: () => {
        this.saved = null;
        void this.opts.onDraft(null);
        void this.show(false);
      },
    });
  }

  private async pickSession(path: string): Promise<void> {
    this.draft = emptyDraft(path);
    this.sessionText = null;
    await this.show(false);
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
    if (!onReview) {
      const skip = foot.createEl("button", { cls: "bts-walk-skip", text: "Skip" });
      skip.addEventListener("click", () => {
        const key = this.stepKey();
        if (key) this.env().set(key, undefined);
        void this.go(this.index + 1);
      });
    }
    const label = onReview ? "Apply" : this.index === REVIEW - 1 ? "Review" : "Next";
    const next = foot.createEl("button", { cls: "bts-walk-next mod-cta", text: label });
    if (onReview) {
      const n = this.review?.included.size ?? 0;
      next.disabled = n === 0;
      next.addEventListener("click", () => void this.apply());
    } else {
      next.addEventListener("click", () => void this.go(this.index + 1));
    }
  }

  private stepKey(): StepKey | null {
    const id = STEPS[this.index]?.id;
    const keys: Record<string, StepKey> = {
      "post-when": "when",
      "post-log": "log",
      "post-secrets": "secrets",
      "post-npcs": "npcs",
      "post-threads": "threads",
      "post-loot": "loot",
      "post-places": "places",
      "post-next": "next",
    };
    return id ? (keys[id] ?? null) : null;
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
        `Updated ${modified} ${modified === 1 ? "note" : "notes"}, created ${created}. Undo with the command Undo last post-session walkthrough.`,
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
