import { checkRow, heading, note, textArea } from "../../post-session/steps/form-kit";
import { priorContext, splitLines, type PrepStepRender } from "./types";

export const renderScenes: PrepStepRender = (el, env) => {
  const { prep } = env;
  heading(el, "Already planned");
  if (prep.seeds.length === 0) {
    note(el, "No scenes yet.", "bts-walk-empty");
  } else {
    const ul = el.createEl("ul", { cls: "bts-prep-list" });
    for (const s of prep.seeds) ul.createEl("li", { text: s });
  }

  const inPlay = new Set(env.draft.threads?.inPlay ?? []);
  const threads = prep.threads.filter((t) => inPlay.has(t.path));
  const existing = env.draft.scenes?.add ?? [];
  const suggestions = threads.map((t) => `Move on: ${t.name}`);
  const chosen = new Set(suggestions.filter((s) => existing.includes(s)));
  const typed = { text: existing.filter((l) => !suggestions.includes(l)).join("\n") };
  const commit = () => {
    const add = [...suggestions.filter((s) => chosen.has(s)), ...splitLines(typed.text)];
    env.set("scenes", add.length === 0 ? undefined : { add });
  };

  if (suggestions.length > 0) {
    heading(el, "Suggested from your threads");
    const list = el.createDiv({ cls: "bts-walk-checks" });
    for (const s of suggestions) {
      checkRow(list, {
        label: s,
        checked: chosen.has(s),
        onChange: (on) => {
          if (on) chosen.add(s);
          else chosen.delete(s);
          commit();
        },
      });
    }
  }

  textArea(el, env, {
    name: "New scenes",
    desc: "One beat per line. Added under Scenes in your GM notes.",
    value: typed.text,
    kind: "scene-ideas",
    context: priorContext(prep),
    rows: 5,
    onChange: (v) => {
      typed.text = v;
      commit();
    },
  });
};
