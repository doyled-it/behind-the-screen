import type { Draft } from "../../../core/post-session/draft";
import {
  dropdown,
  happened,
  heading,
  listEditor,
  named,
  note,
  oneLine,
  textArea,
  textInput,
  updateRows,
} from "./form-kit";
import { NPC_STATUSES, asOptions, opt, refOptions } from "./options";
import type { StepRender } from "./types";

type Npcs = NonNullable<Draft["npcs"]>;

export const renderNpcs: StepRender = (el, env) => {
  const state: Npcs = {
    updates: (env.draft.npcs?.updates ?? []).map((u) => ({ ...u })),
    added: (env.draft.npcs?.added ?? []).map((a) => ({ ...a })),
  };
  const commit = () => {
    const updates = state.updates
      .map((u) => {
        const out: Npcs["updates"][number] = { path: u.path };
        if (opt(u.status)) out.status = u.status;
        if (opt(u.location)) out.location = u.location;
        if (opt(u.note)) out.note = u.note?.trim();
        return out;
      })
      .filter((u) => u.status || u.location || u.note);
    const added = state.added
      .filter((a) => a.name.trim() !== "")
      .map((a) => {
        const out: Npcs["added"][number] = { name: a.name.trim() };
        if (opt(a.role)) out.role = a.role?.trim();
        if (opt(a.status)) out.status = a.status;
        return out;
      });
    env.set("npcs", updates.length === 0 && added.length === 0 ? undefined : { updates, added });
  };

  heading(el, "Met or changed");
  if (env.ctx.npcs.length === 0) note(el, "No NPCs yet. Add one below.", "bts-walk-empty");
  updateRows<Npcs["updates"][number]>(el, {
    refs: env.ctx.npcs,
    items: state.updates,
    toggleLabel: "met or changed",
    blank: (path) => ({ path }),
    onChange: commit,
    fields: (box, item, changed) => {
      dropdown(box, {
        name: "Status",
        options: asOptions(NPC_STATUSES),
        blank: "Unchanged",
        value: item.status ?? "",
        onChange: (v) => ((item.status = v), changed()),
      });
      dropdown(box, {
        name: "Now at",
        options: refOptions(env.ctx.locations),
        blank: "Unchanged",
        value: item.location ?? "",
        onChange: (v) => ((item.location = v), changed()),
      });
      textArea(box, env, {
        name: "Update",
        desc: "One line, added to the note with the session number.",
        value: item.note ?? "",
        kind: "npc-update",
        context: () => [...named("NPC", env.ctx.npcs, item.path), ...happened(env.draft.log?.gm)],
        rows: 2,
        normalise: oneLine,
        onChange: (v) => ((item.note = oneLine(v)), changed()),
      });
    },
  });

  heading(el, "New NPCs");
  listEditor<Npcs["added"][number]>(el, {
    items: state.added,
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
