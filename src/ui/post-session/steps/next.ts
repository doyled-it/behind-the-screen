import { nextSession } from "../../../core/post-session/pick-session";
import { checkRow, happened, note, textArea } from "./form-kit";
import type { StepRender } from "./types";

export const renderNext: StepRender = (el, env) => {
  const state = {
    seeds: (env.draft.next?.seeds ?? []).join("\n"),
    createNext: env.draft.next?.createNext ?? false,
  };
  const commit = () => {
    const seeds = state.seeds
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l !== "");
    env.set(
      "next",
      seeds.length === 0 && !state.createNext ? undefined : { seeds, createNext: state.createNext },
    );
  };

  textArea(el, env, {
    name: "Seeds for next time",
    desc: "One idea per line. They become scene bullets in the next session's GM notes.",
    value: state.seeds,
    kind: "next-seeds",
    context: () => happened(env.draft.log?.gm),
    onChange: (v) => {
      state.seeds = v;
      commit();
    },
  });

  const existing = env.session ? nextSession(env.ctx, env.session) : null;
  if (existing) {
    note(el, `${existing.name} already exists. Seeds go into it.`);
    return;
  }
  const number = (env.session?.number ?? 0) + 1;
  checkRow(el, {
    label: `Create Session ${number} as a planned session`,
    checked: state.createNext,
    inputCls: "bts-walk-create-next",
    onChange: (on) => {
      state.createNext = on;
      commit();
    },
  });
};
