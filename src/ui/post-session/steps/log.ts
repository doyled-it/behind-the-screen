import { happened, textArea } from "./form-kit";
import type { StepRender } from "./types";

export const renderLog: StepRender = (el, env) => {
  const state = { gm: env.draft.log?.gm ?? "", recap: env.draft.log?.recap ?? "" };
  const commit = () =>
    env.set("log", state.gm.trim() === "" && state.recap.trim() === "" ? undefined : { ...state });
  textArea(el, env, {
    name: "What happened",
    desc: "For you only. It goes under the log in your GM notes.",
    value: state.gm,
    kind: "log",
    onChange: (v) => {
      state.gm = v;
      commit();
    },
  });
  textArea(el, env, {
    name: "Player recap",
    desc: "What the table can be told. It is written in the open.",
    value: state.recap,
    kind: "recap",
    context: () => happened(state.gm),
    onChange: (v) => {
      state.recap = v;
      commit();
    },
  });
};
