import { Setting } from "obsidian";
import encounter from "../../../../schemas/encounter.schema.json";
import type { PrepDraft, PrepEncounterAnswer } from "../../../core/pre-session/draft";
import { asOptions, opt } from "../../post-session/steps/options";
import {
  button,
  checkRow,
  dropdown,
  heading,
  listEditor,
  note,
  textInput,
} from "../../post-session/steps/form-kit";
import type { PrepStepRender } from "./types";

type Encounters = NonNullable<PrepDraft["encounters"]>;

const DIFFICULTIES: string[] =
  (encounter as { properties: Record<string, { enum?: string[] }> }).properties["bts-difficulty"]
    ?.enum ?? [];

function creatureRows(
  el: HTMLElement,
  item: PrepEncounterAnswer,
  creatureNames: string[],
  changed: () => void,
): void {
  const holder = el.createDiv({ cls: "bts-prep-creatures" });
  const draw = () => {
    holder.empty();
    item.creatures.forEach((c, i) => {
      const row = holder.createDiv({ cls: "bts-prep-creature" });
      let nameBox: { setValue(v: string): unknown } | null = null;
      if (creatureNames.length > 0) {
        dropdown(row, {
          name: "Known creature",
          options: Object.fromEntries(creatureNames.map((n) => [n, n])),
          blank: "Type a name instead",
          value: creatureNames.includes(c.name) ? c.name : "",
          onChange: (v) => {
            if (v === "") return;
            c.name = v;
            nameBox?.setValue(v);
            changed();
          },
        });
      }
      new Setting(row).setName("Creature name").addText((t) => {
        nameBox = t;
        t.setValue(c.name).onChange((v) => ((c.name = v), changed()));
        t.inputEl.addClass("bts-prep-creature-name");
      });
      textInput(row, {
        name: "Count",
        type: "number",
        value: String(c.count),
        cls: "bts-prep-creature-count",
        onChange: (v) => {
          const n = Math.floor(Number(v));
          c.count = Number.isFinite(n) && n >= 1 ? n : 1;
          changed();
        },
      });
      new Setting(row).setClass("bts-walk-remove").addButton((b) =>
        b
          .setIcon("trash-2")
          .setTooltip("Remove creature")
          .onClick(() => {
            item.creatures.splice(i, 1);
            draw();
            changed();
          }),
      );
    });
    button(
      holder,
      "Add creature",
      "plus",
      () => {
        item.creatures.push({ name: "", count: 1 });
        draw();
      },
      "bts-prep-add-creature",
    );
  };
  draw();
}

export const renderEncounters: PrepStepRender = (el, env) => {
  const { prep } = env;
  const picked = new Set(env.draft.encounters?.link ?? []);
  const added: PrepEncounterAnswer[] = (env.draft.encounters?.added ?? []).map((a) => ({
    ...a,
    creatures: a.creatures.map((c) => ({ ...c })),
  }));
  const commit = () => {
    const list = added
      .filter((a) => a.name.trim() !== "")
      .map((a) => {
        const out: PrepEncounterAnswer = {
          name: a.name.trim(),
          creatures: a.creatures
            .filter((c) => c.name.trim() !== "")
            .map((c) => ({ name: c.name.trim(), count: c.count })),
        };
        if (opt(a.notes)) out.notes = a.notes?.trim();
        if (opt(a.difficulty)) out.difficulty = a.difficulty;
        if (a.build !== undefined) out.build = a.build;
        return out;
      });
    const value: Encounters = { link: [...picked], added: list };
    env.set("encounters", picked.size === 0 && list.length === 0 ? undefined : value);
  };
  const creatureNames = prep.creatures.map((c) => c.name);

  heading(el, "Existing encounters");
  const unlinked = prep.encounters.filter((e) => e.sessionPath !== env.session?.path);
  if (unlinked.length === 0) {
    note(el, "No other encounter notes to link.", "bts-walk-empty");
  } else {
    const list = el.createDiv({ cls: "bts-walk-checks" });
    for (const e of unlinked) {
      checkRow(list, {
        label: e.name,
        checked: picked.has(e.path),
        onChange: (on) => {
          if (on) picked.add(e.path);
          else picked.delete(e.path);
          commit();
        },
      });
    }
  }

  heading(el, "New encounters");
  const holder = el.createDiv();
  const draw = () => {
    holder.empty();
    if (env.builder.isAvailable()) {
      button(
        holder,
        env.builder.label ?? `Build with ${env.builder.id}`,
        "hammer",
        () => {
          void env.builder
            .build({
              campaign: env.ctx.campaign.name,
              session: { number: env.session?.number ?? 0, name: env.session?.name ?? "" },
              creatureNames,
              takenNames: added.map((a) => a.name).filter((n) => n.trim() !== ""),
            })
            .then((spec) => {
              if (!spec) return;
              added.push({
                name: spec.name,
                notes: spec.notes,
                ...(spec.build !== undefined && { build: spec.build }),
                creatures: spec.creatures.map((c) => ({ ...c })),
              });
              commit();
              draw();
            });
        },
        "bts-prep-build",
      );
    }
    listEditor<PrepEncounterAnswer>(holder, {
      items: added,
      addLabel: "Add encounter",
      removeLabel: "Remove encounter",
      blank: () => ({ name: "", creatures: [] }),
      onChange: commit,
      row: (row, item, changed) => {
        textInput(row, {
          name: "Name",
          value: item.name,
          cls: "bts-walk-new-name",
          onChange: (v) => ((item.name = v), changed()),
        });
        textInput(row, {
          name: "Notes",
          value: item.notes ?? "",
          onChange: (v) => ((item.notes = v), changed()),
        });
        dropdown(row, {
          name: "Difficulty",
          options: asOptions(DIFFICULTIES),
          blank: "Not set",
          value: item.difficulty ?? "",
          onChange: (v) => ((item.difficulty = v), changed()),
        });
        creatureRows(row, item, creatureNames, changed);
      },
    });
  };
  draw();
};
