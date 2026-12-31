import type { PrepDraft } from "../../../core/pre-session/draft";
import { opt, refOptions } from "../../post-session/steps/options";
import { appearList } from "./cast";
import { dropdown, heading, listEditor, textInput } from "../../post-session/steps/form-kit";
import type { PrepStepRender } from "./types";

type Places = NonNullable<PrepDraft["places"]>;

export const renderPlaces: PrepStepRender = (el, env) => {
  const picked = new Set(env.draft.places?.appear ?? []);
  const added = (env.draft.places?.added ?? []).map((a) => ({ ...a }));
  const commit = () => {
    const list = added
      .filter((a) => a.name.trim() !== "")
      .map((a) => {
        const out: Places["added"][number] = { name: a.name.trim() };
        if (opt(a.parent)) out.parent = a.parent;
        if (opt(a.kind)) out.kind = a.kind?.trim();
        return out;
      });
    env.set(
      "places",
      picked.size === 0 && list.length === 0 ? undefined : { appear: [...picked], added: list },
    );
  };

  appearList(el, {
    title: "Where it happens",
    refs: env.ctx.locations,
    empty: "No locations yet. Add one below.",
    picked,
    onChange: commit,
  });

  heading(el, "New places");
  listEditor<Places["added"][number]>(el, {
    items: added,
    addLabel: "Add location",
    removeLabel: "Remove location",
    blank: () => ({ name: "" }),
    onChange: commit,
    row: (row, item, changed) => {
      textInput(row, {
        name: "Name",
        value: item.name,
        cls: "bts-walk-new-name",
        onChange: (v) => ((item.name = v), changed()),
      });
      dropdown(row, {
        name: "Inside",
        options: refOptions(env.ctx.locations),
        blank: "Not set",
        value: item.parent ?? "",
        onChange: (v) => ((item.parent = v), changed()),
      });
      textInput(row, {
        name: "Kind",
        value: item.kind ?? "",
        onChange: (v) => ((item.kind = v), changed()),
      });
    },
  });
};
