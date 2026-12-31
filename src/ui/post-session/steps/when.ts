import { linkName } from "../../../core/edit/links";
import type { NoteRef } from "../../../core/post-session/context";
import type { Draft } from "../../../core/post-session/draft";
import { checkRow, heading, listEditor, note, textInput } from "./form-kit";
import { opt, today } from "./options";
import type { StepRender } from "./types";

type When = NonNullable<Draft["when"]>;

/** PCs named by a list of links, matched by note name or path. */
export function pcsFromLinks(pcs: readonly NoteRef[], value: unknown): string[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  const targets = list.map((v) => linkName(v)).filter((t): t is string => t !== null);
  return pcs
    .filter((p) => targets.some((t) => t === p.name || t === p.path.replace(/\.md$/i, "")))
    .map((p) => p.path);
}

/** Default attendance: the latest played session before this one, else every PC. */
function defaultAttendees(env: Parameters<StepRender>[1]): string[] {
  const { ctx, session } = env;
  const before = ctx.sessions.filter(
    (s) => s.status === "played" && (!session || s.number < session.number),
  );
  const last = before[before.length - 1];
  const found = last ? pcsFromLinks(ctx.pcs, last.fm["bts-pcs-present"]) : [];
  return found.length > 0 ? found : ctx.pcs.map((p) => p.path);
}

export const renderWhen: StepRender = (el, env) => {
  const saved = env.draft.when;
  const fm = env.session?.fm ?? {};
  const state: When = {
    played: saved?.played ?? today(),
    attendees: [...(saved?.attendees ?? defaultAttendees(env))],
    fcDate: saved?.fcDate ?? (typeof fm["fc-date"] === "string" ? fm["fc-date"] : undefined),
    fcEnd: saved?.fcEnd ?? (typeof fm["fc-end"] === "string" ? fm["fc-end"] : undefined),
    events: saved?.events.map((e) => ({ ...e })) ?? [],
  };
  const commit = () => {
    const events = state.events
      .filter((e) => e.name.trim() !== "" && e.date.trim() !== "")
      .map((e) => ({ name: e.name.trim(), date: e.date.trim(), description: opt(e.description) }))
      .map((e) => (e.description ? e : { name: e.name, date: e.date }));
    const value: When = {
      played: state.played || today(),
      attendees: [...state.attendees],
      events,
    };
    const fcDate = opt(state.fcDate);
    const fcEnd = opt(state.fcEnd);
    if (fcDate) value.fcDate = fcDate;
    if (fcEnd) value.fcEnd = fcEnd;
    env.set("when", value);
  };

  textInput(el, {
    name: "Date played",
    desc: "The real-world date of the session.",
    value: state.played,
    type: "date",
    onChange: (v) => {
      state.played = v;
      commit();
    },
  });

  heading(el, "Who was there");
  if (env.ctx.pcs.length === 0)
    note(el, "No player characters in this campaign yet.", "bts-walk-empty");
  const group = el.createDiv({ cls: "bts-walk-checks" });
  for (const pc of env.ctx.pcs) {
    checkRow(group, {
      label: pc.name,
      checked: state.attendees.includes(pc.path),
      onChange: (on) => {
        state.attendees = state.attendees.filter((p) => p !== pc.path);
        if (on) state.attendees.push(pc.path);
        commit();
      },
    });
  }

  heading(el, "In-world dates");
  for (const [key, name, desc] of [
    ["fcDate", "Story start", "In-world date the session began."],
    ["fcEnd", "Story end", "In-world date it ended. This becomes the campaign's now."],
  ] as const) {
    textInput(el, {
      name,
      desc,
      value: state[key] ?? "",
      placeholder: "1203-04-14",
      onChange: (v) => {
        state[key] = v;
        commit();
      },
    });
  }

  heading(el, "Dated events");
  listEditor<When["events"][number]>(el, {
    items: state.events,
    addLabel: "Add event",
    removeLabel: "Remove event",
    blank: () => ({ name: "", date: "" }),
    onChange: commit,
    row: (row, item, changed) => {
      textInput(row, {
        name: "Event",
        value: item.name,
        onChange: (v) => ((item.name = v), changed()),
      });
      textInput(row, {
        name: "Date",
        value: item.date,
        placeholder: "1203-04-14",
        onChange: (v) => ((item.date = v), changed()),
      });
      textInput(row, {
        name: "Description",
        value: item.description ?? "",
        onChange: (v) => ((item.description = v), changed()),
      });
    },
  });
};
