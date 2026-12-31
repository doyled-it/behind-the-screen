import { checkRow, note } from "../../post-session/steps/form-kit";
import type { PrepStepRender } from "./types";

export const renderThreads: PrepStepRender = (el, env) => {
  const picked = new Set(env.draft.threads?.inPlay ?? []);
  const commit = () => env.set("threads", picked.size === 0 ? undefined : { inPlay: [...picked] });
  if (env.prep.threads.length === 0) {
    note(el, "No open threads. Add threads in the post-session walkthrough.", "bts-walk-empty");
    return;
  }
  note(el, "Tick the threads this session touches on.");
  const list = el.createDiv({ cls: "bts-walk-checks" });
  for (const t of env.prep.threads) {
    checkRow(list, {
      label: `${t.name}${t.touchedLast ? " (touched last session)" : ""}`,
      ariaLabel: t.name,
      checked: picked.has(t.path),
      onChange: (on) => {
        if (on) picked.add(t.path);
        else picked.delete(t.path);
        commit();
      },
    });
  }
};
