import { Modal, type App } from "obsidian";

/** Shows the export report and asks the DM to confirm. Escape and Cancel write nothing. */
export class PublishConfirmModal extends Modal {
  constructor(
    app: App,
    private readonly campaignName: string,
    private readonly reportText: string,
    private readonly onConfirm: () => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText(this.campaignName);
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("pre", { cls: "bts-publish-report", text: this.reportText });
    const buttons = contentEl.createDiv({ cls: "modal-button-container" });
    const exportButton = buttons.createEl("button", { cls: "mod-cta", text: "Export" });
    exportButton.addEventListener("click", () => {
      this.close();
      this.onConfirm();
    });
    const cancel = buttons.createEl("button", { text: "Cancel" });
    cancel.addEventListener("click", () => this.close());
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
