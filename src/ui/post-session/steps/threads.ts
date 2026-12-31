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
import { THREAD_ACTIONS, THREAD_KINDS, asOptions, opt } from "./options";
import type { StepRender } from "./types";

type Threads = NonNullable<Draft["threads"]>;

export const renderThreads: StepRender = (el, env) => {
  const state: Threads = {
    updates: (env.draft.threads?.updates ?? []).map((u) => ({ ...u })),
    added: (env.draft.threads?.added ?? []).map((a) => ({ ...a })),
  };
  const commit = () => {
    const updates = state.updates.map((u) => {
      const out: Threads["updates"][number] = { path: u.path, action: u.action };
      if (opt(u.note)) out.note = u.note?.trim();
      return out;
    });
    const added = state.added
      .filter((a) => a.name.trim() !== "")
      .map((a) => ({ name: a.name.trim(), kind: a.kind }));
    env.set("threads", updates.length === 0 && added.length === 0 ? undefined : { updates, added });
  };

  heading(el, "Moved on");
  if (env.ctx.threads.length === 0) note(el, "No threads yet. Add one below.", "bts-walk-empty");
  updateRows<Threads["updates"][number]>(el, {
    refs: env.ctx.threads,
    items: state.updates,
    toggleLabel: "changed this session",
    blank: (path) => ({ path, action: "advance" }),
    onChange: commit,
    fields: (box, item, changed) => {
      dropdown(box, {
        name: "What happened",
        options: THREAD_ACTIONS,
        value: item.action,
        onChange: (v) => ((item.action = v as typeof item.action), changed()),
      });
      textArea(box, env, {
        name: "Update",
        desc: "One line, added to the note with the session number.",
        value: item.note ?? "",
        kind: "thread-update",
        context: () => [
          ...named("Thread", env.ctx.threads, item.path),
          ...happened(env.draft.log?.gm),
        ],
        rows: 2,
        normalise: oneLine,
        onChange: (v) => ((item.note = oneLine(v)), changed()),
      });
    },
  });

  heading(el, "New threads");
  listEditor<Threads["added"][number]>(el, {
    items: state.added,
    addLabel: "Add thread",
    removeLabel: "Remove thread",
    blank: () => ({ name: "", kind: THREAD_KINDS[0] ?? "quest" }),
    onChange: commit,
    row: (row, item, changed) => {
      textInput(row, {
        name: "Name",
        value: item.name,
        cls: "bts-walk-new-name",
        onChange: (v) => ((item.name = v), changed()),
      });
      dropdown(row, {
        name: "Kind",
        options: asOptions(THREAD_KINDS),
        value: item.kind,
        onChange: (v) => ((item.kind = v), changed()),
      });
    },
  });
};
