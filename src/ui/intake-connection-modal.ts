import { Modal, setIcon, type App } from "obsidian";

export type SaveOutcome = { ok: true } | { ok: false; error: string };

/** Paste the connection string once. The token is never shown again. */
export class IntakeConnectionModal extends Modal {
  constructor(
    app: App,
    private readonly connected: boolean,
    private readonly onSave: (text: string) => Promise<SaveOutcome>,
    private readonly onRemove: () => Promise<void>,
  ) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, titleEl } = this;
    titleEl.setText("Set up intake connection");
    contentEl.empty();
    contentEl.createEl("p", {
      text: this.connected
        ? "A connection is saved. Paste a new connection string to replace it, or remove it."
        : "Paste the connection string your site admin gave you.",
    });
    const input = contentEl.createEl("input", {
      cls: "bts-intake-input",
      type: "password",
      placeholder: "bts-intake1...",
    });
    contentEl.createEl("p", {
      cls: "bts-intake-warning",
      text:
        "Where the token is kept: if this app has secret storage, the token goes there and stays out of your vault. " +
        "Otherwise it is saved in plain text in this plugin's data.json file, in your vault's configuration folder. " +
        "That file travels with Obsidian Sync, git or a cloud folder if the configuration folder is synced, so " +
        "exclude it from sync and from any public repository. If you think the token leaked, ask your site admin to revoke it.",
    });
    const error = contentEl.createDiv({ cls: "bts-intake-error" });

    const actions = contentEl.createDiv({ cls: "bts-intake-actions" });
    const cancel = actions.createEl("button", { cls: "bts-intake-cancel", text: "Cancel" });
    cancel.addEventListener("click", () => this.close());
    if (this.connected) {
      const remove = actions.createEl("button", { cls: "bts-intake-remove", text: "Remove" });
      setIcon(remove.createSpan({ cls: "bts-intake-icon" }), "trash");
      remove.addEventListener("click", () => {
        void this.onRemove().then(() => this.close());
      });
    }
    const save = actions.createEl("button", { cls: "mod-cta bts-intake-save", text: "Save" });
    setIcon(save.createSpan({ cls: "bts-intake-icon" }), "check");
    save.addEventListener("click", () => {
      void this.onSave(input.value).then((outcome) => {
        if (outcome.ok) {
          input.value = "";
          this.close();
        } else {
          error.setText(outcome.error);
        }
      });
    });
  }
}
