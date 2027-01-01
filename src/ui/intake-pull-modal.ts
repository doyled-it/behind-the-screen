import { Modal, setIcon, type App } from "obsidian";
import type { IntakeApplyResult } from "../core/intake/apply";
import type { IntakePlan } from "../core/intake/plan";
import { formatIntakeReport } from "../core/intake/report";

export interface IntakePullOutcome {
  apply: IntakeApplyResult;
  /** null when there was nothing to acknowledge. */
  ack: { ok: true; deleted: number } | { ok: false; error: string } | null;
}

/** The dry run. Nothing is written until Apply, and a differing note is replaced only if ticked. */
export class IntakePullModal extends Modal {
  private applying = false;

  constructor(
    app: App,
    private readonly plan: IntakePlan,
    private readonly onApply: (replace: ReadonlySet<string>) => Promise<IntakePullOutcome>,
  ) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, titleEl } = this;
    titleEl.setText("Pull new characters");
    contentEl.empty();
    contentEl.createEl("pre", { cls: "bts-intake-report", text: formatIntakeReport(this.plan) });

    const choices: { path: string; box: HTMLInputElement }[] = [];
    for (const e of this.plan.entries) {
      if (e.action !== "conflict") continue;
      const label = contentEl.createEl("label", { cls: "bts-intake-choice" });
      const box = label.createEl("input", { cls: "bts-intake-replace", type: "checkbox" });
      label.createSpan({ text: `Replace ${e.path}` });
      choices.push({ path: e.path, box });
    }

    const actions = contentEl.createDiv({ cls: "bts-intake-actions" });
    const cancel = actions.createEl("button", { cls: "bts-intake-cancel", text: "Cancel" });
    cancel.addEventListener("click", () => this.close());
    if (!this.plan.entries.some((e) => e.action !== "rejected")) return;

    const apply = actions.createEl("button", { cls: "mod-cta bts-intake-apply", text: "Apply" });
    setIcon(apply.createSpan({ cls: "bts-intake-icon" }), "check");
    apply.addEventListener("click", () => {
      const replace = new Set(choices.filter((c) => c.box.checked).map((c) => c.path));
      void this.apply([apply, cancel], actions, replace);
    });
  }

  private async apply(
    buttons: HTMLButtonElement[],
    actions: HTMLElement,
    replace: ReadonlySet<string>,
  ): Promise<void> {
    if (this.applying) return;
    this.applying = true;
    buttons.forEach((b) => (b.disabled = true));
    let outcome: IntakePullOutcome;
    try {
      outcome = await this.onApply(replace);
    } catch (error) {
      outcome = {
        apply: {
          written: [],
          ackIds: [],
          conflicts: [],
          skipped: [],
          rolledBack: [],
          failed: { path: "", message: error instanceof Error ? error.message : String(error) },
        },
        ack: null,
      };
    }
    this.showResult(outcome, actions);
  }

  private showResult({ apply, ack }: IntakePullOutcome, actions: HTMLElement): void {
    const { contentEl } = this;
    actions.remove();
    const out = contentEl.createDiv({ cls: "bts-intake-result" });
    const n = apply.written.length;
    out.createDiv({ text: `Wrote ${n} ${n === 1 ? "note" : "notes"}.` });
    if (apply.skipped.length > 0) {
      out.createDiv({ text: `${apply.skipped.length} differing notes were kept as they are.` });
    }
    if (apply.conflicts.length > 0) {
      out.createDiv({
        text: `${apply.conflicts.length} changed since the plan and were left alone.`,
      });
    }
    if (apply.failed) {
      const where = apply.failed.path === "" ? "Failed" : `Failed on ${apply.failed.path}`;
      const r = apply.rolledBack.length;
      out.createDiv({
        text: `${where}: ${apply.failed.message}. Undid ${r} earlier ${r === 1 ? "change" : "changes"}.`,
      });
    }
    if (ack?.ok) {
      out.createDiv({
        text: `Told the site to delete ${ack.deleted} collected ${ack.deleted === 1 ? "copy" : "copies"}.`,
      });
    } else if (ack) {
      out.createDiv({
        text: `Could not tell the site: ${ack.error}. The copies stay there and plan as unchanged on the next pull.`,
      });
    }
    const close = contentEl.createDiv({ cls: "bts-intake-actions" }).createEl("button", {
      cls: "mod-cta bts-intake-close",
      text: "Close",
    });
    close.addEventListener("click", () => this.close());
  }
}
