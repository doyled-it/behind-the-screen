import { button, heading, note, textArea } from "../../post-session/steps/form-kit";
import { splitLines, type PrepStepRender } from "./types";

export const renderStrongStart: PrepStepRender = (el, env) => {
  const { prep } = env;
  if (prep.strongStart) note(el, `Already in the note: ${prep.strongStart}`);
  const current = { text: env.draft.strongStart?.text ?? "" };
  const commit = () => {
    const text = current.text.trim();
    env.set("strongStart", text === "" ? undefined : { text });
  };
  const area = textArea(el, env, {
    name: "Opening scene",
    desc: "How the session starts. Written under Strong start in your GM notes.",
    value: current.text,
    kind: "strong-start",
    context: prep.recap
      ? [{ label: "Recap", path: prep.previous?.path ?? "", text: prep.recap }]
      : [],
    onChange: (v) => {
      current.text = v;
      commit();
    },
  });

  const lines = [...prep.seeds, ...splitLines(prep.recap)];
  heading(el, "Ideas from last time");
  if (lines.length === 0) {
    note(el, "Nothing to suggest yet. Write the opening in your own words.", "bts-walk-empty");
    return;
  }
  const wrap = el.createDiv({ cls: "bts-prep-uses" });
  for (const line of lines) {
    const row = wrap.createDiv({ cls: "bts-prep-use-row" });
    row.createSpan({ cls: "bts-prep-use-text", text: line });
    button(
      row,
      "Use",
      "corner-down-left",
      () => {
        area.value = area.value.trim() === "" ? line : `${area.value}\n${line}`;
        current.text = area.value;
        commit();
      },
      "bts-prep-use",
    );
  }
};
