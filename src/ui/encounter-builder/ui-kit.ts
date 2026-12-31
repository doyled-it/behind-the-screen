import { setIcon } from "obsidian";

/** A whole number with thousands separators, so 1600 reads 1,600. */
export const fmt = (n: number): string => n.toLocaleString("en-US");

export function plural(n: number, one: string, many: string): string {
  return `${fmt(n)} ${n === 1 ? one : many}`;
}

/** Which `<details>` the DM opened, kept across re-renders so a redraw does not close them. */
export class OpenMemory {
  private readonly keys = new Set<string>();

  details(
    el: HTMLElement,
    key: string,
    summary: string,
    cls: string,
    openByDefault = false,
  ): { details: HTMLDetailsElement; summary: HTMLElement } {
    if (openByDefault) this.keys.add(key);
    const details = el.createEl("details", { cls });
    if (this.keys.has(key)) details.open = true;
    const head = details.createEl("summary", { text: summary, cls: "bts-enc-summary" });
    details.addEventListener("toggle", () => {
      if (details.open) this.keys.add(key);
      else this.keys.delete(key);
    });
    return { details, summary: head };
  }
}

interface FieldOptions {
  label: string;
  value: string;
  cls?: string;
  type?: string;
  placeholder?: string;
  /** Extra text under the label, read with the field. */
  hint?: string;
  attr?: Record<string, string | number>;
  onInput: (value: string) => void;
  onCommit?: (input: HTMLInputElement) => void;
}

/** A labelled input. The label wraps the input, so a tap on the label focuses it. */
export function field(el: HTMLElement, o: FieldOptions): HTMLInputElement {
  const wrap = el.createEl("label", { cls: "bts-enc-field" });
  wrap.createSpan({ cls: "bts-enc-label", text: o.label });
  const input = wrap.createEl("input", {
    type: o.type ?? "text",
    value: o.value,
    cls: o.cls,
    ...(o.placeholder !== undefined && { placeholder: o.placeholder }),
    ...(o.attr && { attr: o.attr }),
  });
  if (o.hint) wrap.createSpan({ cls: "bts-enc-hint-text", text: o.hint });
  input.addEventListener("input", () => o.onInput(input.value));
  if (o.onCommit) input.addEventListener("change", () => o.onCommit?.(input));
  return input;
}

export function textArea(
  el: HTMLElement,
  o: { label: string; value: string; rows?: number; onInput: (v: string) => void },
): HTMLTextAreaElement {
  const wrap = el.createEl("label", { cls: "bts-enc-field" });
  wrap.createSpan({ cls: "bts-enc-label", text: o.label });
  const area = wrap.createEl("textarea", { value: o.value, attr: { rows: o.rows ?? 3 } });
  area.addEventListener("input", () => o.onInput(area.value));
  return area;
}

export function selectField(
  el: HTMLElement,
  o: {
    label: string;
    options: [value: string, label: string][];
    value: string;
    cls?: string;
    onChange: (v: string) => void;
  },
): HTMLSelectElement {
  const wrap = el.createEl("label", { cls: "bts-enc-field" });
  wrap.createSpan({ cls: "bts-enc-label", text: o.label });
  const select = wrap.createEl("select", { cls: o.cls });
  for (const [value, label] of o.options) select.createEl("option", { value, text: label });
  select.value = o.value;
  select.addEventListener("change", () => o.onChange(select.value));
  return select;
}

/** A button with an icon, an optional visible label and always an accessible name. */
export function iconButton(
  el: HTMLElement,
  o: { icon: string; label: string; text?: string; cls?: string; onClick: () => void },
): HTMLButtonElement {
  const b = el.createEl("button", {
    cls: ["bts-enc-btn", ...(o.cls ? [o.cls] : [])],
    attr: { type: "button", "aria-label": o.label },
  });
  setIcon(b.createSpan({ cls: "bts-enc-btn-icon", attr: { "aria-hidden": "true" } }), o.icon);
  if (o.text) b.createSpan({ cls: "bts-enc-btn-label", text: o.text });
  b.addEventListener("click", () => o.onClick());
  return b;
}

export function banner(el: HTMLElement, icon: string, text: string, cls = ""): HTMLElement {
  const row = el.createDiv({ cls: `bts-walk-warning ${cls}`.trim(), attr: { role: "note" } });
  setIcon(row.createSpan({ cls: "bts-walk-icon", attr: { "aria-hidden": "true" } }), icon);
  row.createSpan({ text });
  return row;
}
