import { setIcon } from "obsidian";
import { lineDiff, summarise, type ChangeSet, type DiffLine } from "../../core/edit/changes";

const CONTEXT = 2;

/** Keep changed lines and a little context; mark skipped runs of unchanged lines. */
function trim(diff: DiffLine[]): (DiffLine | null)[] {
  const keep = diff.map((l) => l.op !== "same");
  const near = diff.map((_, i) => {
    for (let d = -CONTEXT; d <= CONTEXT; d++) if (keep[i + d]) return true;
    return false;
  });
  const out: (DiffLine | null)[] = [];
  diff.forEach((line, i) => {
    if (near[i]) out.push(line);
    else if (out[out.length - 1] !== null) out.push(null);
  });
  return out;
}

const MARKER = { add: "+", del: "-", same: " " } as const;
const LABEL = { add: "Added line", del: "Removed line", same: "Unchanged line" } as const;

export function summaryText(created: number, modified: number): string {
  const notes = (n: number) => `${n} ${n === 1 ? "note" : "notes"}`;
  const parts: string[] = [];
  if (modified > 0) parts.push(`${notes(modified)} changed`);
  if (created > 0) parts.push(modified > 0 ? `${created} created` : `${notes(created)} created`);
  return parts.join(", ");
}

/** The review body: warnings, a count, and one diff block per file with an include box. */
export function renderReview(
  el: HTMLElement,
  set: ChangeSet,
  included: ReadonlySet<string>,
  onToggle: (path: string, on: boolean) => void,
): void {
  for (const text of set.notes) {
    const row = el.createDiv({ cls: "bts-walk-warning", attr: { role: "note" } });
    setIcon(row.createSpan({ cls: "bts-walk-icon" }), "info");
    row.createSpan({ text });
  }
  if (set.changes.length === 0) {
    el.createDiv({
      cls: "bts-walk-empty",
      text: "There is nothing to write. Go back and fill in a step, or close this window.",
    });
    return;
  }
  const chosen = { ...set, changes: set.changes.filter((c) => included.has(c.path)) };
  const { created, modified } = summarise(chosen);
  el.createDiv({
    cls: "bts-walk-summary",
    text: chosen.changes.length === 0 ? "No files selected" : summaryText(created, modified),
    attr: { role: "status" },
  });

  for (const change of set.changes) {
    const block = el.createDiv({ cls: "bts-walk-file" });
    const head = block.createEl("label", { cls: "bts-walk-file-head" });
    const box = head.createEl("input", { type: "checkbox" });
    box.checked = included.has(change.path);
    box.addEventListener("change", () => onToggle(change.path, box.checked));
    head.createSpan({ cls: "bts-walk-file-path", text: change.path });
    head.createSpan({
      cls: `bts-walk-badge is-${change.kind}`,
      text: change.kind === "create" ? "Created" : "Modified",
    });
    const body = block.createDiv({
      cls: "bts-walk-diff",
      attr: { role: "group", "aria-label": `Changes to ${change.path}` },
    });
    for (const line of trim(lineDiff(change.before ?? "", change.after))) {
      if (line === null) {
        body.createDiv({ cls: "bts-walk-diff-gap", text: "…" });
        continue;
      }
      const row = body.createDiv({
        cls: `bts-walk-diff-line is-${line.op}`,
        attr: { title: LABEL[line.op] },
      });
      row.createSpan({
        cls: "bts-walk-diff-mark",
        text: MARKER[line.op],
        attr: { "aria-hidden": "true" },
      });
      row.createSpan({ cls: "bts-walk-diff-text", text: line.text === "" ? " " : line.text });
    }
  }
}
