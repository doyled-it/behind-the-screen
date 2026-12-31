import type { Draft } from "../../../core/post-session/draft";
import { dropdown, heading, listEditor, note, textInput, updateRows } from "./form-kit";
import { LOOT_STATUSES, asOptions, opt, refOptions } from "./options";
import type { StepEnv, StepRender } from "./types";

type Loot = NonNullable<Draft["loot"]>;

/** PCs, NPCs and places a piece of loot can be held by. */
function holders(env: StepEnv): Record<string, string> {
  return {
    ...refOptions(env.ctx.pcs, "PC: "),
    ...refOptions(env.ctx.npcs, "NPC: "),
    ...refOptions(env.ctx.locations, "Place: "),
  };
}

export const renderLoot: StepRender = (el, env) => {
  const state: Loot = {
    added: (env.draft.loot?.added ?? []).map((a) => ({ ...a })),
    updates: (env.draft.loot?.updates ?? []).map((u) => ({ ...u })),
  };
  const who = holders(env);
  const commit = () => {
    const added = state.added
      .filter((a) => a.name.trim() !== "")
      .map((a) => {
        const out: Loot["added"][number] = { name: a.name.trim() };
        for (const key of ["holder", "value", "rarity", "description"] as const) {
          const v = opt(a[key]);
          if (v) out[key] = v;
        }
        return out;
      });
    const updates = state.updates
      .map((u) => {
        const out: Loot["updates"][number] = { path: u.path };
        if (opt(u.holder)) out.holder = u.holder;
        if (opt(u.status)) out.status = u.status;
        return out;
      })
      .filter((u) => u.holder || u.status);
    env.set("loot", added.length === 0 && updates.length === 0 ? undefined : { added, updates });
  };

  heading(el, "Handed out");
  listEditor<Loot["added"][number]>(el, {
    items: state.added,
    addLabel: "Add item",
    removeLabel: "Remove item",
    blank: () => ({ name: "" }),
    onChange: commit,
    row: (row, item, changed) => {
      textInput(row, {
        name: "Item",
        value: item.name,
        cls: "bts-walk-new-name",
        onChange: (v) => ((item.name = v), changed()),
      });
      dropdown(row, {
        name: "Held by",
        options: who,
        blank: "Nobody yet",
        value: item.holder ?? "",
        onChange: (v) => ((item.holder = v), changed()),
      });
      textInput(row, {
        name: "Value",
        value: item.value ?? "",
        onChange: (v) => ((item.value = v), changed()),
      });
      textInput(row, {
        name: "Rarity",
        value: item.rarity ?? "",
        onChange: (v) => ((item.rarity = v), changed()),
      });
    },
  });

  heading(el, "Existing items");
  if (env.ctx.loot.length === 0) note(el, "No loot notes yet.", "bts-walk-empty");
  updateRows<Loot["updates"][number]>(el, {
    refs: env.ctx.loot,
    items: state.updates,
    toggleLabel: "changed hands or status",
    blank: (path) => ({ path }),
    onChange: commit,
    fields: (box, item, changed) => {
      dropdown(box, {
        name: "Held by",
        options: who,
        blank: "Unchanged",
        value: item.holder ?? "",
        onChange: (v) => ((item.holder = v), changed()),
      });
      dropdown(box, {
        name: "Status",
        options: asOptions(LOOT_STATUSES),
        blank: "Unchanged",
        value: item.status ?? "",
        onChange: (v) => ((item.status = v), changed()),
      });
    },
  });
};
