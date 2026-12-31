import { formatCr } from "../../core/encounters/cr";
import { nextCrXp } from "../../core/encounter-builder/dials";
import { findInCatalog, type CatalogCreature } from "../../core/encounter-builder/catalog";
import type { BuildRead, LineRead } from "../../core/encounter-builder/read";
import { addMonster, clampCount, type BuilderState } from "../../core/encounter-builder/state";
import { field, fmt, iconButton, type OpenMemory } from "./ui-kit";

export interface MonstersEnv {
  state: BuilderState;
  catalog: readonly CatalogCreature[];
  open: OpenMemory;
  /** A value changed. Redraw the read and the dials, not the rows. */
  edited(): void;
  /** A row was added or removed. Redraw the rows too. */
  listChanged(focus: "add" | "keep"): void;
  read(): BuildRead;
}

const ORIGIN: Record<LineRead["from"], string> = {
  published: "",
  estimate: "Estimate",
  typed: "Your CR",
  lair: "Lair",
  unknown: "",
};

function xpLine(line: LineRead | undefined, c: CatalogCreature | undefined): string {
  if (!line || line.from === "unknown" || line.xpEach === undefined) {
    return "No challenge rating yet. Type one below.";
  }
  const cr = line.cr ?? c?.estimate?.cr;
  const crText = cr === undefined ? "" : `CR ${formatCr(cr)}, `;
  return `${crText}${fmt(line.xpEach)} XP each, ${fmt(line.xpTotal)} XP in all`;
}

function why(el: HTMLElement, env: MonstersEnv, c: CatalogCreature, key: string): void {
  const est = c.estimate;
  if (!est) return;
  const { details } = env.open.details(el, `why:${key}`, "Why this estimate", "bts-enc-why");
  const body = details.createDiv({ cls: "bts-enc-why-body" });
  if (est.cr === undefined) {
    body.createDiv({ text: "No estimate is possible from this note. Type a challenge rating." });
  } else {
    body.createDiv({ text: `Estimated, not published: CR ${formatCr(est.cr)}.` });
  }
  const list = body.createEl("ul");
  for (const r of est.reasoning) list.createEl("li", { text: `${r.label}: ${r.reason}` });
  for (const a of est.assumptions) list.createEl("li", { text: `Assumed: ${a}` });
  if (est.lairCr !== undefined) {
    body.createDiv({
      cls: "bts-enc-weak",
      text: `In its lair the estimate is CR ${formatCr(est.lairCr)}. This figure is weak: a note beside the CR, not a number to plan on.`,
    });
  }
}

function adjust(
  el: HTMLElement,
  env: MonstersEnv,
  i: number,
  c: CatalogCreature | undefined,
): void {
  const m = env.state.monsters[i];
  if (!m) return;
  const hasLair = c !== undefined && c.lairActions.length > 0;
  const title = hasLair ? "HP and lair" : "HP";
  const { details } = env.open.details(el, `adjust:${m.name}`, title, "bts-enc-adjust");
  const hp = field(details, {
    label: "HP each",
    type: "number",
    value: m.hp === undefined ? "" : String(m.hp),
    placeholder: c?.statHp === undefined ? "From the stat block" : `${c.statHp} in the stat block`,
    cls: "bts-enc-hp",
    attr: { min: 1, inputmode: "numeric" },
    onInput: (v) => {
      const n = Math.floor(Number(v));
      if (v.trim() === "" || !Number.isFinite(n) || n < 1) delete m.hp;
      else m.hp = n;
      env.edited();
    },
  });
  void hp;
  if (!c || c.lairActions.length === 0) return;
  const lairXp = field(details, {
    label: "Lair XP each",
    type: "number",
    value: m.lairXp === undefined ? "" : String(m.lairXp),
    hint: "Counted one CR step higher, as SRD lair stat blocks are. Empty keeps the normal XP.",
    cls: "bts-enc-lair-xp",
    attr: { min: 0, inputmode: "numeric" },
    onInput: (v) => {
      const n = Number(v);
      if (v.trim() === "" || !Number.isFinite(n) || n < 0) delete m.lairXp;
      else m.lairXp = Math.floor(n);
      env.edited();
    },
  });
  lairXp.disabled = !m.inLair;
  const row = details.createEl("label", { cls: "bts-walk-check" });
  const box = row.createEl("input", { type: "checkbox", cls: "bts-enc-lair" });
  box.checked = m.inLair === true;
  row.createSpan({ text: "Fights in its lair" });
  box.addEventListener("change", () => {
    m.inLair = box.checked;
    if (box.checked) {
      const line = env.read().lines[i];
      const next = line?.cr === undefined ? undefined : nextCrXp(line.cr);
      if (next !== undefined) m.lairXp = next;
    } else {
      delete m.lairXp;
    }
    lairXp.value = m.lairXp === undefined ? "" : String(m.lairXp);
    lairXp.disabled = !box.checked;
    env.edited();
  });
}

/** The creature rows. Returns a function that refreshes each row's XP text after an edit. */
export function renderMonsters(el: HTMLElement, env: MonstersEnv): (read: BuildRead) => void {
  const refreshers: ((read: BuildRead) => void)[] = [];
  const { state } = env;
  if (state.monsters.length === 0) {
    el.createDiv({ cls: "bts-walk-empty", text: "No creatures yet. Add one below." });
  }
  state.monsters.forEach((m, i) => {
    const c = findInCatalog(env.catalog, m.name);
    const published = c !== undefined && (c.cr !== undefined || c.xp !== undefined);
    const row = el.createDiv({
      cls: "bts-enc-monster",
      attr: { role: "group", "aria-label": m.name },
    });
    const top = row.createDiv({ cls: "bts-enc-monster-top" });
    top.createSpan({ cls: "bts-enc-monster-name", text: m.name });
    // The stepper and Remove wrap together when the name needs the whole line.
    const actions = top.createDiv({ cls: "bts-enc-monster-actions" });
    const step = actions.createDiv({ cls: "bts-enc-stepper" });
    let count: HTMLInputElement | null = null;
    const bump = (by: number) => {
      m.count = clampCount(m.count + by);
      if (count) count.value = String(m.count);
      env.edited();
    };
    iconButton(step, {
      icon: "minus",
      label: `Fewer ${m.name}`,
      cls: "bts-enc-minus",
      onClick: () => bump(-1),
    });
    count = field(step, {
      label: "Count",
      type: "number",
      value: String(m.count),
      cls: "bts-enc-count",
      attr: { min: 1, max: 99, inputmode: "numeric", "aria-label": `Count of ${m.name}` },
      onInput: (v) => {
        m.count = clampCount(v);
        env.edited();
      },
      onCommit: (input) => {
        input.value = String(clampCount(m.count));
      },
    });
    iconButton(step, {
      icon: "plus",
      label: `More ${m.name}`,
      cls: "bts-enc-plus",
      onClick: () => bump(1),
    });
    iconButton(actions, {
      icon: "trash-2",
      label: `Remove ${m.name}`,
      cls: "bts-enc-remove",
      onClick: () => {
        state.monsters.splice(i, 1);
        env.listChanged("add");
      },
    });

    const info = row.createDiv({ cls: "bts-enc-xp" });
    const badge = info.createSpan({ cls: "bts-enc-badge" });
    const text = info.createSpan({ cls: "bts-enc-xpline" });
    const paint = (read: BuildRead) => {
      const line = read.lines[i];
      const label = line ? ORIGIN[line.from] : "";
      badge.setText(label);
      badge.toggleClass("is-hidden", label === "");
      text.setText(xpLine(line, c));
    };
    paint(env.read());
    refreshers.push(paint);

    if (!published) {
      field(row, {
        label: "Challenge rating (yours)",
        value: m.cr ?? "",
        placeholder:
          c?.estimate?.cr === undefined ? "For example 1/2 or 3" : "Replaces the estimate",
        cls: "bts-enc-cr",
        onInput: (v) => {
          if (v.trim() === "") delete m.cr;
          else m.cr = v.trim();
          env.edited();
        },
      });
    }
    if (c) why(row, env, c, m.name);
    adjust(row, env, i, c);
  });
  return (read) => refreshers.forEach((r) => r(read));
}

/** The add form: a name with the vault's creatures as suggestions, and a CR for ones not in the vault. */
export function renderAddForm(el: HTMLElement, env: MonstersEnv, uid: string): HTMLInputElement {
  const form = el.createDiv({ cls: "bts-enc-add" });
  const listId = `bts-enc-creatures-${uid}`;
  const hint = form.createDiv({ cls: "bts-enc-hint-text", attr: { role: "status" } });
  const nameInput = field(form, {
    label: "Creature",
    value: "",
    placeholder: "Pick from your vault or type a name",
    cls: "bts-enc-add-name",
    attr: { list: listId, autocomplete: "off" },
    onInput: () => hint.setText(""),
  });
  const list = form.createEl("datalist", { attr: { id: listId } });
  for (const c of env.catalog) list.createEl("option", { value: c.name });
  const cr = field(form, {
    label: "Challenge rating",
    value: "",
    placeholder: "Only for creatures not in your vault",
    cls: "bts-enc-add-cr",
    onInput: () => undefined,
  });
  const add = () => {
    const typed = nameInput.value.trim();
    if (typed === "") {
      hint.setText("Type a creature name first.");
      nameInput.focus();
      return;
    }
    const found = findInCatalog(env.catalog, typed);
    const name = found?.name ?? typed;
    env.state.monsters = addMonster(env.state, name).monsters;
    const line = env.state.monsters.find((m) => m.name.toLowerCase() === name.toLowerCase());
    const published = found !== undefined && (found.cr !== undefined || found.xp !== undefined);
    if (line && cr.value.trim() !== "" && !published) line.cr = cr.value.trim();
    nameInput.value = "";
    cr.value = "";
    hint.setText(`Added ${name}.`);
    env.listChanged("keep");
    nameInput.focus();
  };
  nameInput.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    add();
  });
  iconButton(form, {
    icon: "plus",
    label: "Add creature",
    text: "Add creature",
    cls: "bts-enc-add-btn",
    onClick: add,
  });
  return nameInput;
}
