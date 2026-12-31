import { heading, note } from "../../post-session/steps/form-kit";
import { splitLines, type PrepStepRender } from "./types";

function list(el: HTMLElement, items: string[], empty: string): void {
  if (items.length === 0) {
    note(el, empty, "bts-walk-empty");
    return;
  }
  const ul = el.createEl("ul", { cls: "bts-prep-list" });
  for (const item of items) ul.createEl("li", { text: item });
}

/** The read-only look at last session. Writes nothing. */
export const renderBrief: PrepStepRender = (el, env) => {
  const { prep } = env;
  const box = el.createDiv({ cls: "bts-prep-brief" });
  const last = prep.previous ? prep.previous.name : null;

  heading(box, last ? `Recap of ${last}` : "Recap");
  const lines = splitLines(prep.recap);
  if (lines.length === 0) {
    note(box, "No recap yet for the previous session.", "bts-walk-empty");
  } else {
    const details = box.createEl("details", { cls: "bts-prep-recap" });
    details.createEl("summary", { text: "Show the recap" });
    for (const line of lines) details.createEl("p", { text: line });
  }

  heading(box, "Scene seeds");
  list(box, prep.seeds, "No scene seeds yet.");

  heading(box, "Secrets carried forward");
  list(
    box,
    prep.carried.map((s) => s.text),
    "No unrevealed secrets are carried forward.",
  );

  heading(box, "Open threads");
  list(
    box,
    prep.threads.map(
      (t) => `${t.name} (${t.status}${t.touchedLast ? ", touched last session" : ""})`,
    ),
    "No open threads.",
  );

  heading(box, "NPCs last session");
  list(
    box,
    prep.lastNpcs.map((n) => {
      const status = typeof n.fm["bts-status"] === "string" ? n.fm["bts-status"] : "";
      return status ? `${n.name} (${status})` : n.name;
    }),
    "No NPCs were listed last session.",
  );
};
