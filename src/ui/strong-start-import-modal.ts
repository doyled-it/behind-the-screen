import { Modal, setIcon, type App } from "obsidian";
import { formatImportReport } from "../core/import/strong-start/report";
import type { ApplyResult, ImportPlan } from "../core/import/strong-start/types";

/** Shows the dry-run report. Nothing changes until Apply is pressed. */
export class StrongStartImportModal extends Modal {
  private applying = false;

  constructor(
    app: App,
    private readonly plan: ImportPlan,
    private readonly onApply: () => Promise<ApplyResult>,
  ) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, titleEl } = this;
    titleEl.setText("Import from Strong Start");
    contentEl.empty();
    contentEl.createEl("pre", { cls: "bts-import-report", text: formatImportReport(this.plan) });

    const actions = contentEl.createDiv({ cls: "bts-import-actions" });
    const canApply = this.plan.notes.some((n) => n.action === "import");
    const cancel = actions.createEl("button", { text: "Cancel" });
    cancel.addEventListener("click", () => this.close());
    if (!canApply) return;

    const apply = actions.createEl("button", { cls: "mod-cta", text: "Apply" });
    setIcon(apply.createSpan({ cls: "bts-import-icon" }), "check");
    apply.addEventListener("click", () => {
      void this.apply([apply, cancel], actions);
    });
  }

  private async apply(buttons: HTMLButtonElement[], actions: HTMLElement): Promise<void> {
    if (this.applying) return;
    this.applying = true;
    buttons.forEach((b) => (b.disabled = true));
    let result: ApplyResult;
    try {
      result = await this.onApply();
    } catch (error) {
      result = {
        written: [],
        conflicts: [],
        rolledBack: [],
        failed: { path: "", message: error instanceof Error ? error.message : String(error) },
      };
    }
    this.showResult(result, actions);
  }

  private showResult(result: ApplyResult, actions: HTMLElement): void {
    const { contentEl } = this;
    actions.remove();
    const out = contentEl.createDiv({ cls: "bts-import-result" });
    out.createDiv({ text: `Imported ${result.written.length} notes.` });
    if (result.conflicts.length > 0) {
      out.createDiv({
        text: `${result.conflicts.length} changed since the plan and were skipped.`,
      });
    }
    if (result.failed) {
      const where = result.failed.path === "" ? "Failed" : `Failed on ${result.failed.path}`;
      const n = result.rolledBack.length;
      out.createDiv({
        text: `${where}: ${result.failed.message}. Restored ${n} earlier ${n === 1 ? "note" : "notes"}.`,
      });
    }
    const close = contentEl.createDiv({ cls: "bts-import-actions" }).createEl("button", {
      cls: "mod-cta",
      text: "Close",
    });
    close.addEventListener("click", () => this.close());
  }
}
