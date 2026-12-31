import type { PrepDraft } from "../../../core/pre-session/draft";
import { NPC_STATUSES, asOptions, opt } from "../../post-session/steps/options";
import { appearList } from "./cast";
import { dropdown, heading, listEditor, textInput } from "../../post-session/steps/form-kit";
import type { PrepStepRender } from "./types";

type Npcs = NonNullable<PrepDraft["npcs"]>;

export const renderNpcs: PrepStepRender = (el, env) => {
  const picked = new Set(env.draft.npcs?.appear ?? []);
  const added = (env.draft.npcs?.added ?? []).map((a) => ({ ...a }));
  const commit = () => {
    const list = added
      .filter((a) => a.name.trim() !== "")
      .map((a) => {
        const out: Npcs["added"][number] = { name: a.name.trim() };
        if (opt(a.role)) out.role = a.role?.trim();
        if (opt(a.status)) out.status = a.status;
        return out;
      });
    env.set(
      "npcs",
      picked.size === 0 && list.length === 0 ? undefined : { appear: [...picked], added: list },
    );
  };

  appearList(el, {
    title: "Who appears",
    refs: env.ctx.npcs,
    first: env.prep.lastNpcs,
    empty: "No NPCs yet. Add one below.",
    picked,
    onChange: commit,
  });

  heading(el, "New NPCs");
  listEditor<Npcs["added"][number]>(el, {
    items: added,
    addLabel: "Add NPC",
    removeLabel: "Remove NPC",
    blank: () => ({ name: "" }),
    onChange: commit,
    row: (row, item, changed) => {
      textInput(row, {
        name: "Name",
        value: item.name,
        cls: "bts-walk-new-name",
        onChange: (v) => ((item.name = v), changed()),
      });
      textInput(row, {
        name: "Role",
        value: item.role ?? "",
        onChange: (v) => ((item.role = v), changed()),
      });
      dropdown(row, {
        name: "Status",
        options: asOptions(NPC_STATUSES),
        blank: "Not set",
        value: item.status ?? "",
        onChange: (v) => ((item.status = v), changed()),
      });
    },
  });
};
