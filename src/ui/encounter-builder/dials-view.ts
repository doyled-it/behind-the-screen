import { BAND_TEXT } from "../../core/encounter-builder/read";
import type { Dial, Snapshot } from "../../core/encounter-builder/dials";
import { fmt, iconButton, plural } from "./ui-kit";

export interface DialsHooks {
  /** The dial just applied, which `Undo change` reverses. */
  undo: { title: string } | null;
  apply(dial: Dial): void;
  undoLast(): void;
  /** Ask the advisor for ideas, when one is available. */
  ideas: { label: string; run(): void; busy: boolean; lines: string[] } | null;
  /** Why there are no dials, when there are none. */
  empty: string;
}

function describe(s: Snapshot): string {
  const hp = s.totalHp === undefined ? "" : `, ${fmt(s.totalHp)} HP`;
  return `${BAND_TEXT[s.band].title}, ${fmt(s.totalXp)} XP, ${plural(s.enemyCount, "enemy", "enemies")}${hp}`;
}

/** The suggested changes, each with its before and after, and the undo for the last one applied. */
export function renderDials(
  el: HTMLElement,
  dials: Dial[],
  hooks: DialsHooks,
): { heading: HTMLElement; undo: HTMLElement | null; ideas: HTMLElement | null } {
  el.empty();
  const heading = el.createEl("h3", {
    cls: "bts-enc-heading",
    text: "Dials",
    attr: { tabindex: "-1" },
  });
  el.createDiv({
    cls: "bts-walk-help",
    text: "Each change shows what it does before you take it. Nothing applies on its own.",
  });
  let undoBtn: HTMLElement | null = null;
  let ideasBtn: HTMLElement | null = null;
  if (hooks.undo) {
    const bar = el.createDiv({ cls: "bts-enc-undo-bar", attr: { role: "status" } });
    bar.createSpan({ text: `Applied: ${hooks.undo.title}.` });
    undoBtn = iconButton(bar, {
      icon: "undo-2",
      label: `Undo change: ${hooks.undo.title}`,
      text: "Undo change",
      cls: "bts-enc-undo",
      onClick: () => hooks.undoLast(),
    });
  }
  if (dials.length === 0) el.createDiv({ cls: "bts-walk-empty", text: hooks.empty });
  for (const dial of dials) {
    const card = el.createDiv({
      cls: "bts-enc-dial",
      attr: { role: "group", "aria-label": dial.title },
    });
    const head = card.createDiv({ cls: "bts-enc-dial-head" });
    head.createEl("h4", { cls: "bts-enc-dial-title", text: dial.title });
    if (dial.onTarget) head.createSpan({ cls: "bts-enc-badge is-good", text: "Lands on target" });
    card.createDiv({ cls: "bts-enc-dial-change", text: dial.change });
    const now = card.createDiv({ cls: "bts-enc-ba" });
    now.createSpan({ cls: "bts-enc-ba-label", text: "Now:" });
    now.createSpan({ text: describe(dial.before) });
    const after = card.createDiv({ cls: "bts-enc-ba" });
    after.createSpan({ cls: "bts-enc-ba-label", text: "After:" });
    after.createSpan({ text: describe(dial.after) });
    if (dial.driversAdded.length > 0) {
      card.createDiv({ cls: "bts-enc-ba-drivers", text: `Adds: ${dial.driversAdded.join("; ")}` });
    }
    if (dial.driversCleared.length > 0) {
      card.createDiv({
        cls: "bts-enc-ba-drivers",
        text: `Clears: ${dial.driversCleared.join("; ")}`,
      });
    }
    iconButton(card, {
      icon: "check",
      label: `Apply: ${dial.title}`,
      text: "Apply",
      cls: "bts-enc-dial-apply",
      onClick: () => hooks.apply(dial),
    });
  }
  if (hooks.ideas) {
    const ideas = hooks.ideas;
    const b = iconButton(el, {
      icon: "sparkles",
      label: ideas.label,
      text: ideas.label,
      cls: "bts-enc-ideas-btn",
      onClick: () => ideas.run(),
    });
    b.disabled = ideas.busy;
    ideasBtn = b;
    if (ideas.lines.length > 0) {
      const list = el.createEl("ul", { cls: "bts-enc-ideas" });
      for (const line of ideas.lines) list.createEl("li", { text: line });
    }
  }
  return { heading, undo: undoBtn, ideas: ideasBtn };
}
