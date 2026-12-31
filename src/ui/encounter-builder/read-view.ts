import { setIcon } from "obsidian";
import { BAND_TEXT, type BuildRead } from "../../core/encounter-builder/read";
import type { Aim } from "../../core/encounter-builder/state";
import { fmt, plural, type OpenMemory } from "./ui-kit";

export interface ReadParts {
  status: HTMLElement;
  top: HTMLElement;
  more: HTMLElement;
}

const AIM: Record<Aim, string> = { low: "Low", moderate: "Moderate", high: "High" };
const SEVERITY = {
  info: { icon: "info", word: "Note" },
  caution: { icon: "alert-triangle", word: "Caution" },
  warning: { icon: "alert-octagon", word: "Warning" },
} as const;

/** The one line a screen reader hears when the read changes: band, XP and the High budget. */
export function statusText(read: BuildRead): string {
  const { rating } = read;
  if (rating.party.size === 0) return "Not rated. Add a character with a level to get a rating";
  if (read.lines.length === 0) return "Not rated. Add a creature to see how hard the fight is";
  const base = `${BAND_TEXT[rating.band].title}, ${fmt(rating.totalXp)} of ${fmt(rating.party.budget.high)} XP`;
  return rating.complete ? base : `${base}, at least`;
}

function targetText(read: BuildRead, aim: Aim): string {
  if (!read.target) return "";
  const from = fmt(read.target.above + 1);
  const goal = `Aim: ${AIM[aim]}, ${from} to ${fmt(read.target.upTo)} XP.`;
  if (read.lines.length === 0) return goal;
  // With an unknown XP the total is a minimum: it can be over, but it cannot be on target.
  if (!read.rating.complete && read.offTarget <= 0) {
    return `${goal} At least ${fmt(read.rating.totalXp)} XP, cannot tell yet.`;
  }
  if (read.offTarget === 0) return `${goal} On target.`;
  const away = fmt(Math.abs(read.offTarget));
  return `${goal} ${read.offTarget < 0 ? `${away} XP short.` : `${away} XP over.`}`;
}

function scale(el: HTMLElement, read: BuildRead): void {
  const { budget } = read.rating.party;
  const total = read.rating.totalXp;
  const max = Math.max(budget.high * 1.25, total * 1.05, 1);
  const pct = (xp: number) => `${Math.min(100, (xp / max) * 100).toFixed(1)}%`;
  const track = el.createDiv({ cls: "bts-enc-scale", attr: { "aria-hidden": "true" } });
  if (read.target) {
    const zone = track.createDiv({ cls: "bts-enc-scale-zone" });
    zone.style.setProperty("--bts-from", pct(read.target.above));
    zone.style.setProperty("--bts-to", pct(read.target.upTo));
  }
  for (const [cls, xp] of [
    ["low", budget.low],
    ["moderate", budget.moderate],
    ["high", budget.high],
  ] as const) {
    track.createDiv({ cls: `bts-enc-scale-tick is-${cls}` }).style.setProperty("--bts-at", pct(xp));
  }
  const mark = track.createDiv({ cls: "bts-enc-scale-mark" });
  mark.style.setProperty("--bts-at", pct(total));
  if (read.rating.band === "beyond-high") mark.addClass("is-past");
  el.createDiv({
    cls: "bts-enc-budgets",
    text: `Low ${fmt(budget.low)}, Moderate ${fmt(budget.moderate)}, High ${fmt(budget.high)} XP`,
  });
}

/** Redraw the read. The status line is updated in place so assistive tech announces the change. */
export function renderRead(
  parts: ReadParts,
  read: BuildRead,
  aim: Aim,
  open: OpenMemory,
  attribution: string,
): void {
  const { rating } = read;
  parts.status.setText(statusText(read));
  parts.status.toggleClass("is-past", rating.band === "beyond-high");
  parts.top.empty();
  parts.more.empty();

  if (rating.party.size > 0) scale(parts.top, read);
  const goal = targetText(read, aim);
  if (goal !== "") parts.top.createDiv({ cls: "bts-enc-target", text: goal });
  const empty = read.lines.length === 0;
  if (!empty) {
    const hp = read.totalHp === undefined ? "HP unknown" : `${fmt(read.totalHp)} HP`;
    parts.top.createDiv({
      cls: "bts-enc-counts",
      text: `${plural(read.enemyCount, "enemy", "enemies")}, ${hp}`,
    });
  }
  if (rating.extraXp > 0) {
    parts.top.createDiv({
      cls: "bts-enc-own",
      text: `Includes ${fmt(rating.extraXp)} XP from your own hazard numbers.`,
    });
  }

  // With no creature the status line has already said all there is to say.
  if (!empty) {
    parts.more.createDiv({ cls: "bts-enc-meaning", text: BAND_TEXT[rating.band].meaning });
  }
  if (!rating.complete) {
    parts.more.createDiv({
      cls: "bts-enc-warn",
      text: "Some creatures have no challenge rating yet, so the total is a minimum.",
    });
  }
  for (const w of rating.warnings) {
    const row = parts.more.createDiv({ cls: "bts-enc-warn" });
    setIcon(row.createSpan({ cls: "bts-walk-icon", attr: { "aria-hidden": "true" } }), "info");
    row.createSpan({ text: w.message });
  }
  if (!empty && rating.drivers.length > 0) {
    parts.more.createEl("h4", { cls: "bts-enc-subhead", text: "What drives this" });
    for (const d of rating.drivers) {
      const sev = SEVERITY[d.severity];
      const { details, summary } = open.details(
        parts.more,
        // Several of the DM's own entries share one driver id.
        d.id === "extra" ? `driver:extra:${d.summary}` : `driver:${d.id}`,
        "",
        `bts-enc-driver is-${d.severity}`,
      );
      summary.empty();
      setIcon(
        summary.createSpan({ cls: "bts-walk-icon", attr: { "aria-hidden": "true" } }),
        sev.icon,
      );
      summary.createSpan({ cls: "bts-enc-driver-word", text: `${sev.word}: ` });
      summary.createSpan({ text: d.summary });
      details.createDiv({ cls: "bts-enc-driver-reason", text: d.reason });
    }
  }
  const about = open.details(parts.more, "about", "About these numbers", "bts-enc-about");
  about.details.createDiv({ text: attribution });
}
