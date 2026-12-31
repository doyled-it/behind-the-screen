import type { Aim, BuilderState, Condition, Favours } from "../../core/encounter-builder/state";
import { field, iconButton, selectField, textArea, type OpenMemory } from "./ui-kit";

export interface ContextEnv {
  state: BuilderState;
  open: OpenMemory;
  edited(): void;
}

const AIMS: [Aim, string][] = [
  ["low", "Low"],
  ["moderate", "Moderate"],
  ["high", "High"],
];
const FAVOURS: [Favours, string][] = [
  ["monsters", "The monsters"],
  ["party", "The characters"],
  ["both", "Both sides"],
];

/** Name, notes, session (write mode) and the difficulty the DM aims for. */
export function renderDetails(
  el: HTMLElement,
  env: ContextEnv,
  sessions: { path: string; label: string }[] | null,
): HTMLInputElement {
  const { state } = env;
  const name = field(el, {
    label: "Encounter name",
    value: state.name,
    cls: "bts-enc-name",
    attr: { autocomplete: "off" },
    onInput: (v) => {
      state.name = v;
      env.edited();
    },
  });
  textArea(el, {
    label: "Notes",
    value: state.notes,
    onInput: (v) => {
      state.notes = v;
      env.edited();
    },
  });
  selectField(el, {
    label: "Aim for",
    options: AIMS,
    value: state.aim,
    cls: "bts-enc-aim",
    onChange: (v) => {
      state.aim = v as Aim;
      env.edited();
    },
  });
  if (sessions) {
    selectField(el, {
      label: "Session",
      options: [["", "No session"], ...sessions.map((s): [string, string] => [s.path, s.label])],
      value: state.sessionPath ?? "",
      cls: "bts-enc-session",
      onChange: (v) => {
        state.sessionPath = v === "" ? null : v;
        env.edited();
      },
    });
  }
  return name;
}

function partySummary(state: BuilderState): string {
  const inFight = state.party.filter((p) => p.in).length;
  return `Party: ${inFight} of ${state.party.length} in the fight`;
}

export function renderParty(el: HTMLElement, env: ContextEnv): void {
  const { state } = env;
  const { details, summary } = env.open.details(el, "party", partySummary(state), "bts-enc-party");
  const list = details.createDiv();
  const guestLevel = { value: "" };
  const update = () => {
    summary.setText(partySummary(state));
    env.edited();
  };
  const draw = (focusAdd: boolean) => {
    list.empty();
    if (state.party.length === 0) {
      list.createDiv({
        cls: "bts-walk-empty",
        text: "No characters found. Add a guest with a level to get a rating.",
      });
    }
    state.party.forEach((p, i) => {
      const row = list.createDiv({ cls: "bts-enc-party-row" });
      const box = row.createEl("label", { cls: "bts-walk-check" });
      const input = box.createEl("input", {
        type: "checkbox",
        attr: { "aria-label": `Include ${p.name}` },
      });
      input.checked = p.in;
      input.addEventListener("change", () => {
        p.in = input.checked;
        update();
      });
      box.createSpan({ text: p.name });
      field(row, {
        label: "Level",
        type: "number",
        value: typeof p.level === "number" || typeof p.level === "string" ? String(p.level) : "",
        cls: "bts-enc-level",
        attr: { min: 1, max: 20, inputmode: "numeric", "aria-label": `Level of ${p.name}` },
        onInput: (v) => {
          const n = Number(v);
          p.level = v.trim() !== "" && Number.isFinite(n) ? n : v;
          update();
        },
      });
      if (p.guest) {
        iconButton(row, {
          icon: "trash-2",
          label: `Remove ${p.name}`,
          onClick: () => {
            state.party.splice(i, 1);
            draw(true);
            update();
          },
        });
      }
    });
    const add = list.createDiv({ cls: "bts-enc-add" });
    const level = field(add, {
      label: "Guest level",
      type: "number",
      value: guestLevel.value,
      cls: "bts-enc-guest-level",
      attr: { min: 1, max: 20, inputmode: "numeric" },
      onInput: (v) => (guestLevel.value = v),
    });
    iconButton(add, {
      icon: "plus",
      label: "Add guest",
      text: "Add guest",
      cls: "bts-enc-add-guest",
      onClick: () => {
        const n = Math.floor(Number(guestLevel.value));
        if (!Number.isFinite(n) || n < 1) return;
        const guests = state.party.filter((p) => p.guest).length;
        state.party.push({ name: `Guest ${guests + 1}`, level: n, in: true, guest: true });
        guestLevel.value = "";
        draw(true);
        update();
      },
    });
    if (focusAdd) level.focus();
  };
  draw(false);
}

export function renderConditions(el: HTMLElement, env: ContextEnv): void {
  const { state } = env;
  const label = () => `Environment and hazards (${state.conditions.length})`;
  const { details, summary } = env.open.details(
    el,
    "conditions",
    label(),
    "bts-enc-conditions",
    state.conditions.length > 0,
  );
  details.createDiv({
    cls: "bts-walk-help",
    text: "The SRD gives no XP for terrain or hazards. Say who each one favours, and add XP only if you want to count your own number.",
  });
  const list = details.createDiv();
  const update = () => {
    summary.setText(label());
    env.edited();
  };
  const draw = (focusRow: number | null) => {
    list.empty();
    state.conditions.forEach((c: Condition, i) => {
      const row = list.createDiv({
        cls: "bts-enc-condition",
        attr: { role: "group", "aria-label": c.name || `Entry ${i + 1}` },
      });
      const name = field(row, {
        label: "Name",
        value: c.name,
        cls: "bts-enc-condition-name",
        onInput: (v) => {
          c.name = v;
          update();
        },
      });
      field(row, {
        label: "What it does",
        value: c.text ?? "",
        onInput: (v) => {
          if (v.trim() === "") delete c.text;
          else c.text = v;
          update();
        },
      });
      selectField(row, {
        label: "Favours",
        options: FAVOURS,
        value: c.favours,
        onChange: (v) => {
          c.favours = v as Favours;
          update();
        },
      });
      field(row, {
        label: "XP (your number)",
        type: "number",
        value: c.xp === undefined ? "" : String(c.xp),
        hint: "Optional. This is your own number, counted toward the band.",
        cls: "bts-enc-condition-xp",
        attr: { min: 0, inputmode: "numeric" },
        onInput: (v) => {
          const n = Number(v);
          if (v.trim() === "" || !Number.isFinite(n) || n < 0) delete c.xp;
          else c.xp = Math.floor(n);
          update();
        },
      });
      iconButton(row, {
        icon: "trash-2",
        label: `Remove ${c.name || `entry ${i + 1}`}`,
        onClick: () => {
          state.conditions.splice(i, 1);
          draw(null);
          update();
        },
      });
      if (focusRow === i) name.focus();
    });
    iconButton(list, {
      icon: "plus",
      label: "Add terrain or hazard",
      text: "Add terrain or hazard",
      cls: "bts-enc-add-condition",
      onClick: () => {
        state.conditions.push({ name: "", favours: "monsters" });
        draw(state.conditions.length - 1);
        update();
      },
    });
  };
  draw(null);
}
