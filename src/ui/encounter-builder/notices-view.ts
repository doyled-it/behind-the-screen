import type { BuilderState } from "../../core/encounter-builder/state";
import { banner, iconButton } from "./ui-kit";

export interface NoticesEnv {
  tracker: string | undefined;
  missing: string[];
  /** One line for each creature name that two or more notes share. */
  duplicates: string[];
  saved: BuilderState | null;
  resume(saved: BuilderState): void;
  discard(): void;
}

/** Warnings and the offer to resume an unfinished build, above the screen. */
export function renderNotices(el: HTMLElement, env: NoticesEnv): void {
  el.empty();
  if (env.tracker) banner(el, "alert-triangle", env.tracker, "bts-enc-tracker");
  if (env.missing.length > 0) {
    banner(
      el,
      "alert-triangle",
      `These creatures are not in your vault now: ${env.missing.join(", ")}. They stay in the build and need a challenge rating.`,
      "bts-enc-missing",
    );
  }
  if (env.duplicates.length > 0) {
    banner(el, "alert-triangle", env.duplicates.join(" "), "bts-enc-duplicates");
  }
  const saved = env.saved;
  if (!saved) return;
  const box = el.createDiv({ cls: "bts-walk-banner bts-enc-resume" });
  box.createSpan({ text: `You have an unfinished encounter: ${saved.name.trim() || "untitled"}.` });
  iconButton(box, {
    icon: "history",
    label: "Resume",
    text: "Resume",
    cls: "bts-enc-resume-btn",
    onClick: () => env.resume(saved),
  });
  iconButton(box, {
    icon: "trash-2",
    label: "Discard and start new",
    text: "Discard and start new",
    cls: "bts-enc-discard-btn",
    onClick: () => env.discard(),
  });
}
