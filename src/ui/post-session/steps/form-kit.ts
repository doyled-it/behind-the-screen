import { Notice, Platform, Setting, setIcon } from "obsidian";
import type { DraftKind, DraftRequest } from "../../../core/post-session/draft-provider";
import type { StepEnv } from "./types";

export type DraftContext = DraftRequest["context"];

/** The DM's own account of the session, as a context block. Empty when there is none. */
export function happened(gm: string | undefined): DraftContext {
  const text = (gm ?? "").trim();
  return text === "" ? [] : [{ label: "What happened", path: "", text }];
}

/** The name of the note a row is about, as a context block. Empty when the note is unknown. */
export function named(
  label: string,
  refs: readonly { path: string; name: string }[],
  path: string,
): DraftContext {
  const ref = refs.find((r) => r.path === path);
  return ref ? [{ label, path, text: ref.name }] : [];
}

export function note(el: HTMLElement, text: string, cls = "bts-walk-note"): HTMLElement {
  return el.createDiv({ cls, text });
}

export function textInput(
  el: HTMLElement,
  o: {
    name: string;
    desc?: string;
    value: string;
    placeholder?: string;
    type?: string;
    cls?: string;
    onChange: (v: string) => void;
  },
): void {
  const s = new Setting(el).setName(o.name);
  if (o.desc) s.setDesc(o.desc);
  s.addText((t) => {
    t.setValue(o.value).onChange(o.onChange);
    if (o.placeholder) t.setPlaceholder(o.placeholder);
    if (o.type) t.inputEl.type = o.type;
    if (o.cls) t.inputEl.addClass(o.cls);
  });
}

/** A multi-line field. Shows "Draft with <provider>" only when the provider is available. */
export function textArea(
  el: HTMLElement,
  env: Pick<StepEnv, "ctx" | "provider" | "session">,
  o: {
    name: string;
    desc?: string;
    value: string;
    placeholder?: string;
    kind?: DraftKind;
    /** Existing note text passed to the provider with the request. A function is read when Draft is pressed. */
    context?: DraftContext | (() => DraftContext);
    /** Visible rows; defaults to a tall field for prose. */
    rows?: number;
    /** Applied to a provider draft before it is shown, so the box matches what is stored. */
    normalise?: (v: string) => string;
    onChange: (v: string) => void;
  },
): HTMLTextAreaElement {
  const s = new Setting(el).setName(o.name).setClass("bts-walk-area");
  if (o.desc) s.setDesc(o.desc);
  let area: HTMLTextAreaElement | null = null;
  s.addTextArea((t) => {
    t.setValue(o.value).onChange(o.onChange);
    if (o.placeholder) t.setPlaceholder(o.placeholder);
    t.inputEl.rows = o.rows ?? (Platform.isMobile ? 5 : 7);
    area = t.inputEl;
  });
  const field = area as unknown as HTMLTextAreaElement;
  const kind = o.kind;
  if (!kind || !env.provider.isAvailable()) return field;
  const label = `Draft with ${env.provider.id}`;
  new Setting(el).setClass("bts-walk-ai").addButton((b) => {
    // Obsidian's setIcon replaces a button's content, so icon and label get a span each.
    setIcon(b.buttonEl.createSpan({ cls: "bts-walk-btn-icon" }), "sparkles");
    const text = b.buttonEl.createSpan({ cls: "bts-walk-btn-label", text: label });
    b.onClick(() => {
      if (!area) return;
      b.setDisabled(true);
      text.setText("Drafting");
      const session = env.session;
      void env.provider
        .draft({
          kind,
          campaign: env.ctx.campaign.name,
          session: { number: session?.number ?? 0, name: session?.name ?? "" },
          input: area.value,
          context: typeof o.context === "function" ? o.context() : (o.context ?? []),
        })
        .then((text) => {
          if (text === null) {
            if (!env.provider.reportsOwnOutcome) new Notice("The provider returned no draft.");
          } else if (area) {
            const shown = o.normalise ? o.normalise(text) : text;
            area.value = shown;
            o.onChange(shown);
          }
        })
        .catch(() => new Notice("Drafting failed. Your text is unchanged."))
        .finally(() => {
          b.setDisabled(false);
          text.setText(label);
        });
    });
  });
  return field;
}

/** A native checkbox with a visible label. `inputCls` goes on the input. */
export function checkRow(
  el: HTMLElement,
  o: {
    label: string;
    /** Spoken name when it should say more than the visible label. */
    ariaLabel?: string;
    checked: boolean;
    inputCls?: string;
    onChange: (on: boolean) => void;
  },
): HTMLInputElement {
  const row = el.createEl("label", { cls: "bts-walk-check" });
  const box = row.createEl("input", { type: "checkbox", cls: o.inputCls });
  if (o.ariaLabel) box.setAttribute("aria-label", o.ariaLabel);
  box.checked = o.checked;
  box.addEventListener("change", () => o.onChange(box.checked));
  row.createSpan({ text: o.label });
  return box;
}

export function dropdown(
  el: HTMLElement,
  o: {
    name: string;
    options: Record<string, string>;
    value: string;
    /** Label of the empty choice; omit when a value is always required. */
    blank?: string;
    cls?: string;
    onChange: (v: string) => void;
  },
): void {
  new Setting(el).setName(o.name).addDropdown((d) => {
    if (o.blank !== undefined) d.addOption("", o.blank);
    d.addOptions(o.options).setValue(o.value).onChange(o.onChange);
    if (o.cls) d.selectEl.addClass(o.cls);
  });
}

export function button(
  el: HTMLElement,
  label: string,
  icon: string,
  onClick: () => void,
  cls = "bts-walk-add",
): void {
  new Setting(el).addButton((b) => {
    b.buttonEl.empty();
    setIcon(b.buttonEl.createSpan({ cls: "bts-walk-btn-icon" }), icon);
    b.buttonEl.createSpan({ cls: "bts-walk-btn-label", text: label });
    b.onClick(onClick);
    b.buttonEl.addClass(cls);
  });
}

/**
 * Rows the DM adds and removes (new NPCs, events). Edits mutate `items` in place and call
 * `onChange`; add and remove redraw the list.
 */
export function listEditor<T>(
  el: HTMLElement,
  o: {
    items: T[];
    addLabel: string;
    removeLabel: string;
    blank: () => T;
    row: (row: HTMLElement, item: T, changed: () => void) => void;
    onChange: () => void;
  },
): void {
  const holder = el.createDiv({ cls: "bts-walk-list" });
  const draw = () => {
    holder.empty();
    o.items.forEach((item, i) => {
      const row = holder.createDiv({ cls: "bts-walk-row" });
      o.row(row, item, o.onChange);
      new Setting(row).setClass("bts-walk-remove").addButton((b) =>
        b
          .setIcon("trash-2")
          .setTooltip(o.removeLabel)
          .onClick(() => {
            o.items.splice(i, 1);
            draw();
            o.onChange();
          }),
      );
    });
    button(holder, o.addLabel, "plus", () => {
      o.items.push(o.blank());
      draw();
    });
  };
  draw();
}

/**
 * One row per existing note with a "changed" box that reveals that note's fields. `items` holds
 * the ticked ones; ticking adds a blank item, unticking removes it.
 */
export function updateRows<T extends { path: string }>(
  el: HTMLElement,
  o: {
    refs: readonly { path: string; name: string }[];
    items: T[];
    toggleLabel: string;
    blank: (path: string) => T;
    fields: (box: HTMLElement, item: T, changed: () => void) => void;
    onChange: () => void;
  },
): void {
  for (const ref of o.refs) {
    const wrap = el.createDiv({ cls: "bts-walk-update" });
    let detail: HTMLElement | null = null;
    const show = (item: T | undefined) => {
      detail?.detach();
      detail = null;
      if (!item) return;
      detail = wrap.createDiv({ cls: "bts-walk-update-fields" });
      o.fields(detail, item, o.onChange);
    };
    const existing = o.items.find((i) => i.path === ref.path);
    checkRow(wrap, {
      label: ref.name,
      ariaLabel: `${ref.name}: ${o.toggleLabel}`,
      checked: !!existing,
      inputCls: "bts-walk-update-toggle",
      onChange: (on) => {
        const at = o.items.findIndex((i) => i.path === ref.path);
        if (on && at < 0) o.items.push(o.blank(ref.path));
        if (!on && at >= 0) o.items.splice(at, 1);
        show(o.items.find((i) => i.path === ref.path));
        o.onChange();
      },
    });
    show(existing);
  }
}

export function heading(el: HTMLElement, text: string, icon?: string): void {
  const s = new Setting(el).setName(text).setHeading();
  if (icon) setIcon(s.nameEl.createSpan({ cls: "bts-walk-icon" }), icon);
}

/** Collapse line breaks so a one-line update stays one line in the note. */
export function oneLine(text: string): string {
  return text.replace(/\s*\r?\n\s*/g, " ");
}
