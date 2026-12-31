import type { NoteRef } from "../../../core/post-session/context";
import { checkRow, heading, note } from "../../post-session/steps/form-kit";

/** A checklist of existing notes that appear this session. Calls `onChange` with the ticked paths. */
export function appearList(
  el: HTMLElement,
  o: {
    title: string;
    refs: readonly NoteRef[];
    first?: readonly NoteRef[];
    empty: string;
    picked: Set<string>;
    onChange: () => void;
  },
): void {
  heading(el, o.title);
  const firstPaths = new Set((o.first ?? []).map((r) => r.path));
  const ordered = [...(o.first ?? []), ...o.refs.filter((r) => !firstPaths.has(r.path))];
  if (ordered.length === 0) {
    note(el, o.empty, "bts-walk-empty");
    return;
  }
  const list = el.createDiv({ cls: "bts-walk-checks" });
  for (const r of ordered) {
    checkRow(list, {
      label: `${r.name}${firstPaths.has(r.path) ? " (last session)" : ""}`,
      ariaLabel: r.name,
      checked: o.picked.has(r.path),
      onChange: (on) => {
        if (on) o.picked.add(r.path);
        else o.picked.delete(r.path);
        o.onChange();
      },
    });
  }
}
