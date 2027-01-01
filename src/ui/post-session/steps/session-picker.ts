import { Setting } from "obsidian";
import type { Draft } from "../../../core/post-session/draft";
import type { CampaignContext } from "../../../core/post-session/context";
import { button, note } from "./form-kit";

export interface PickerEnv {
  ctx: CampaignContext;
  draft: Draft;
  /** A saved draft for this campaign and the chosen session, if there is one. */
  resumable: { draft: Draft; savedAt: string } | null;
  choose(path: string): void;
  create(number: number): void;
  resume(): void;
  discard(): void;
}

/** The session chooser at the top of step 1, with the empty state and the saved-draft offer. */
export function renderPicker(el: HTMLElement, env: PickerEnv): void {
  const box = el.createDiv({ cls: "bts-walk-picker" });
  const { sessions } = env.ctx;
  if (sessions.length === 0) {
    const n = env.draft.createSessionNumber;
    if (n) {
      note(box, `Session ${n} will be created when you apply.`);
    } else {
      note(box, "This campaign has no sessions yet.", "bts-walk-empty");
      button(box, "Create Session 1", "plus", () => env.create(1), "bts-walk-create-session");
    }
    return;
  }
  new Setting(box)
    .setName("Session")
    .setDesc("Everything below is written to this session.")
    .addDropdown((d) => {
      for (const s of sessions) d.addOption(s.path, `${s.name}${s.status ? ` (${s.status})` : ""}`);
      d.setValue(env.draft.sessionPath ?? sessions[0]?.path ?? "").onChange((v) => env.choose(v));
    });
  const saved = env.resumable;
  if (saved) {
    const when = saved.savedAt.slice(0, 10);
    const banner = box.createDiv({ cls: "bts-walk-banner" });
    banner.createSpan({ text: `You have a saved draft from ${when} for this session.` });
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
