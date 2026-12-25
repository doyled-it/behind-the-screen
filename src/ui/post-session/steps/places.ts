import type { Draft } from "../../../core/post-session/draft";
import { checkRow, dropdown, heading, listEditor, note, textInput } from "./form-kit";
import { opt, refOptions } from "./options";
import type { StepRender } from "./types";

type Places = NonNullable<Draft["places"]>;

export const renderPlaces: StepRender = (el, env) => {
  const state: Places = {
    visited: [...(env.draft.places?.visited ?? [])],
    added: (env.draft.places?.added ?? []).map((a) => ({ ...a })),
  };
  const commit = () => {
    const added = state.added
      .filter((a) => a.name.trim() !== "")
      .map((a) => {
        const out: Places["added"][number] = { name: a.name.trim() };
        if (opt(a.parent)) out.parent = a.parent;
        if (opt(a.kind)) out.kind = a.kind?.trim();
        return out;
      });
    env.set(
      "places",
      state.visited.length === 0 && added.length === 0
        ? undefined
        : { visited: [...state.visited], added },
    );
  };

  heading(el, "Visited");
  if (env.ctx.locations.length === 0)
    note(el, "No locations yet. Add one below.", "bts-walk-empty");
  const group = el.createDiv({ cls: "bts-walk-checks" });
  for (const place of env.ctx.locations) {
    checkRow(group, {
      label: place.name,
      checked: state.visited.includes(place.path),
      onChange: (on) => {
        state.visited = state.visited.filter((p) => p !== place.path);
        if (on) state.visited.push(place.path);
        commit();
      },
    });
  }

  heading(el, "New locations");
  listEditor<Places["added"][number]>(el, {
    items: state.added,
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
        blank: "Nowhere in particular",
        value: item.parent ?? "",
        onChange: (v) => ((item.parent = v), changed()),
      });
      textInput(row, {
        name: "Kind",
        desc: "For example town, ruin or road.",
        value: item.kind ?? "",
        onChange: (v) => ((item.kind = v), changed()),
      });
    },
  });
};
