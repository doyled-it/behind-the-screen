import { heading, note, textArea } from "../../post-session/steps/form-kit";
import { priorContext, splitLines, type PrepStepRender } from "./types";

export const renderSecrets: PrepStepRender = (el, env) => {
  const { prep } = env;
  heading(el, "Carried forward");
  if (prep.carried.length === 0) {
    note(el, "No unrevealed secrets are carried forward.", "bts-walk-empty");
  } else {
    const ul = el.createEl("ul", { cls: "bts-prep-list" });
    for (const s of prep.carried) ul.createEl("li", { text: s.text });
  }
  let text = (env.draft.secrets?.add ?? []).join("\n");
  textArea(el, env, {
    name: "New secrets and clues",
    desc: "One per line. Each becomes a task with a block id so you can tick it when revealed.",
    value: text,
    kind: "secret-ideas",
    context: priorContext(prep),
    rows: 5,
    onChange: (v) => {
      text = v;
      const add = splitLines(v);
      env.set("secrets", add.length === 0 ? undefined : { add });
    },
  });
};
