import { setIcon } from "obsidian";
import type { Campaign } from "../core/campaigns";

export const NO_CAMPAIGN = "No campaign";

/** Fill the status bar item with a book icon and the active campaign name. */
export function renderStatus(el: HTMLElement, campaign: Campaign | null, canSelect: boolean): void {
  const label = `Active campaign: ${campaign?.name ?? "none"}`;
  el.empty();
  el.addClass("bts-status");
  setIcon(el.createSpan({ cls: "bts-status-icon" }), "book-open");
  el.createSpan({ cls: "bts-status-text", text: campaign?.name ?? NO_CAMPAIGN });
  el.setAttribute("aria-label", label);
  el.setAttribute("title", label);
  if (canSelect) {
    el.addClass("bts-status-clickable");
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
  } else {
    el.removeClass("bts-status-clickable");
    el.removeAttribute("role");
    el.removeAttribute("tabindex");
  }
}
