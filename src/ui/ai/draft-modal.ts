import { Modal, setIcon, type App } from "obsidian";
import { cleanDraft, playerWarning } from "../../core/ai/clean";
import { DraftError, type Reply } from "../../core/ai/errors";
import type { DraftKind } from "../../core/post-session/draft-provider";

export type Outcome = { use: "replace" | "add"; text: string } | null;

export interface DraftModalOptions {
  label: string;
  preview: string;
  destination: string;
  model: string;
  kind: DraftKind;
  hasText: boolean;
  /** True for an HTTP request, which cannot be recalled once sent. */
  http: boolean;
  send: (signal: AbortSignal) => Promise<Reply>;
}

const BILLING_NOTE = "Stops waiting. A request already sent may still be billed.";

class DraftModal extends Modal {
  private readonly controller = new AbortController();
  private done = false;
  private waiting = false;

  constructor(
    app: App,
    private readonly o: DraftModalOptions,
    private readonly settle: (outcome: Outcome) => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.modalEl.addClass("bts-ai");
    this.titleEl.setText(`Draft with ${this.o.label}`);
    this.renderBefore();
  }

  override onClose(): void {
    if (this.waiting) this.controller.abort();
    this.waiting = false;
    this.finish(null);
    this.contentEl.empty();
  }

  private finish(outcome: Outcome): void {
    if (this.done) return;
    this.done = true;
    this.settle(outcome);
  }

  private choose(outcome: Outcome): void {
    this.finish(outcome);
    this.close();
  }

  private button(
    parent: HTMLElement,
    text: string,
    cls: string[],
    icon: string,
    onClick: () => void,
  ) {
    const b = parent.createEl("button", { cls: ["bts-ai-btn", ...cls] });
    setIcon(b.createSpan({ cls: "bts-ai-icon" }), icon);
    b.createSpan({ text });
    b.addEventListener("click", onClick);
    return b;
  }

  private renderBefore(): void {
    const el = this.contentEl;
    el.empty();
    el.createEl("p", { cls: "bts-ai-destination", text: this.o.destination });
    if (this.o.model !== "")
      el.createEl("p", { cls: "bts-ai-model", text: `Model: ${this.o.model}` });
    el.createEl("p", {
      cls: "bts-ai-hint",
      text: this.o.http
        ? "This is everything that will be sent. Nothing leaves until you press Send."
        : "This is everything the plugin hands to the program. Nothing leaves until you press Send.",
    });
    const pre = el.createEl("pre", { cls: "bts-ai-preview" });
    pre.setText(this.o.preview);
    // It scrolls, so a keyboard user needs to be able to focus it to read all of it.
    pre.setAttribute("tabindex", "0");
    pre.setAttribute("aria-label", "What will be sent");
    const row = el.createDiv({ cls: "bts-ai-buttons" });
    this.button(row, "Send", ["bts-ai-send", "mod-cta"], "send", () => this.startSend());
    this.button(row, "Cancel", ["bts-ai-cancel"], "x", () => this.choose(null));
  }

  private startSend(): void {
    if (this.waiting || this.done) return;
    this.waiting = true;
    const el = this.contentEl;
    el.empty();
    el.createEl("p", { cls: "bts-ai-waiting", text: `Waiting for ${this.o.label}...` });
    const row = el.createDiv({ cls: "bts-ai-buttons" });
    this.button(row, "Cancel", ["bts-ai-cancel"], "x", () => this.choose(null));
    el.createEl("p", {
      cls: "bts-ai-hint",
      text: this.o.http ? BILLING_NOTE : "Cancel stops the program.",
    });

    let pending: Promise<Reply>;
    try {
      pending = this.o.send(this.controller.signal);
    } catch {
      pending = Promise.reject(new Error("failed"));
    }
    pending.then(
      (reply) => {
        if (!this.waiting) return;
        this.waiting = false;
        this.renderResult(reply);
      },
      (e: unknown) => {
        if (!this.waiting) return;
        this.waiting = false;
        this.renderError(e instanceof DraftError ? e.message : "The request failed.");
      },
    );
  }

  private renderError(message: string): void {
    const el = this.contentEl;
    el.empty();
    el.createEl("p", { cls: "bts-ai-error", text: message });
    el.createEl("p", { cls: "bts-ai-hint", text: "Your text is unchanged." });
    const row = el.createDiv({ cls: "bts-ai-buttons" });
    this.button(row, "Close", ["bts-ai-close"], "x", () => this.choose(null));
  }

  private renderResult(reply: Reply): void {
    const cleaned = cleanDraft(reply.text, this.o.kind);
    if (cleaned.text === "") {
      this.renderError("The model sent nothing usable.");
      return;
    }
    const el = this.contentEl;
    el.empty();
    const area = el.createEl("textarea", {
      cls: "bts-ai-draft",
      attr: { readonly: "true", "aria-label": "The draft" },
    });
    area.value = cleaned.text;
    area.rows = 10;
    if (cleaned.removed.length > 0) {
      el.createEl("p", { cls: "bts-ai-hint", text: `Removed: ${cleaned.removed.join(", ")}.` });
    }
    if (reply.truncated) {
      el.createEl("p", { cls: "bts-ai-hint", text: "The reply was cut off at the length limit." });
    }
    const warning = playerWarning(this.o.kind);
    if (warning !== null) el.createEl("p", { cls: "bts-ai-warning", text: warning });
    const row = el.createDiv({ cls: "bts-ai-buttons" });
    const text = cleaned.text;
    if (this.o.hasText) {
      this.button(row, "Replace my text", ["bts-ai-replace", "mod-cta"], "replace", () =>
        this.choose({ use: "replace", text }),
      );
      this.button(row, "Add below my text", ["bts-ai-add"], "plus", () =>
        this.choose({ use: "add", text }),
      );
    } else {
      this.button(row, "Use draft", ["bts-ai-use", "mod-cta"], "check", () =>
        this.choose({ use: "replace", text }),
      );
    }
    this.button(row, "Discard", ["bts-ai-discard"], "trash-2", () => this.choose(null));
  }
}

/** Opens the send screen. `result` settles once, with the DM's choice or null. */
export function openDraftModal(
  app: App,
  o: DraftModalOptions,
): { result: Promise<Outcome>; cancel(): void } {
  let settle!: (outcome: Outcome) => void;
  const result = new Promise<Outcome>((resolve) => {
    settle = resolve;
  });
  const modal = new DraftModal(app, o, settle);
  modal.open();
  return { result, cancel: () => modal.close() };
}
