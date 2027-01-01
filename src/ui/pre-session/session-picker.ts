import { Setting } from "obsidian";
import type { CampaignContext, SessionRef } from "../../core/post-session/context";
import type { PrepDraft } from "../../core/pre-session/draft";
import { button, note } from "../post-session/steps/form-kit";

export interface PrepPickerEnv {
  ctx: CampaignContext;
  draft: PrepDraft;
  /** A saved draft for this campaign and the chosen session, if there is one. */
  resumable: { savedAt: string } | null;
  choose(path: string): void;
  create(number: number): void;
  resume(): void;
  discard(): void;
}

/** The lowest-numbered session not yet played, else null (so the DM can create the next one). */
export function defaultPrepSession(ctx: CampaignContext): SessionRef | null {
  return ctx.sessions.find((s) => s.status !== "played") ?? null;
}

export function nextSessionNumber(ctx: CampaignContext): number {
  return ctx.sessions.reduce((max, s) => Math.max(max, s.number), 0) + 1;
}

/** The session chooser at the top of step 1, with the empty state and the saved-draft offer. */
export function renderPrepPicker(el: HTMLElement, env: PrepPickerEnv): void {
  const box = el.createDiv({ cls: "bts-walk-picker" });
  const { sessions } = env.ctx;
  const n = env.draft.createSessionNumber;
  if (n !== undefined) {
    note(box, `Session ${n} will be created when you apply.`);
    return;
  }
  if (sessions.length === 0) {
    note(box, "This campaign has no sessions yet.", "bts-walk-empty");
  } else {
    new Setting(box)
      .setName("Session")
      .setDesc("Everything below is written to this session.")
      .addDropdown((d) => {
        // With no session chosen (every one played), show a blank so the dropdown matches the draft.
        if (!env.draft.sessionPath) d.addOption("", "Choose a session");
        for (const s of sessions)
          d.addOption(s.path, `${s.name}${s.status ? ` (${s.status})` : ""}`);
        d.setValue(env.draft.sessionPath ?? "").onChange((v) => env.choose(v));
      });
  }
  if (!sessions.some((s) => s.status !== "played")) {
    const num = nextSessionNumber(env.ctx);
    button(box, `Create Session ${num}`, "plus", () => env.create(num), "bts-walk-create-session");
  }
  if (env.resumable) {
    const banner = box.createDiv({ cls: "bts-walk-banner" });
    banner.createSpan({
      text: `You have a saved draft from ${env.resumable.savedAt.slice(0, 10)} for this session.`,
    });
    new Setting(banner)
      .addButton((b) => {
        b.setButtonText("Resume draft")
          .setCta()
          .onClick(() => env.resume());
        b.buttonEl.addClass("bts-walk-resume");
      })
      .addButton((b) => b.setButtonText("Discard draft").onClick(() => env.discard()));
  }
}
