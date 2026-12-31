import { listSecrets } from "../../../core/edit/callout";
import { nextSession } from "../../../core/post-session/pick-session";
import { checkRow, note } from "./form-kit";
import type { StepRender } from "./types";

/** The draft token for a secret: its block id, or `line:<n>` when it has none. */
const token = (s: { id: string | null; line: number }) => s.id ?? `line:${s.line}`;

export const renderSecrets: StepRender = (el, env) => {
  const open = env.sessionText === null ? [] : listSecrets(env.sessionText).filter((s) => !s.done);
  if (open.length === 0) {
    note(el, "No open secrets or clues in this session's GM notes.", "bts-walk-empty");
    return;
  }
  const saved = env.draft.secrets;
  const revealed = new Set(saved?.revealed ?? []);
  const carryOff = new Set(
    saved ? open.map(token).filter((t) => !revealed.has(t) && !saved.carry.includes(t)) : [],
  );
  const commit = () =>
    env.set("secrets", {
      revealed: open.map(token).filter((t) => revealed.has(t)),
      carry: open.map(token).filter((t) => !revealed.has(t) && !carryOff.has(t)),
    });

  const next = env.session ? nextSession(env.ctx, env.session) : null;
  if (!next) {
    note(
      el,
      "There is no next session yet, so nothing carries over unless you create one in the last step.",
    );
  }
  note(el, "Tick the secrets the players learned. The rest can carry forward.");
  for (const secret of open) {
    const t = token(secret);
    const row = el.createDiv({ cls: "bts-walk-secret" });
    let carryBox: HTMLElement | null = null;
    const drawCarry = () => {
      carryBox?.detach();
      carryBox = null;
      if (revealed.has(t)) return;
      carryBox = row.createDiv({ cls: "bts-walk-secret-carry" });
      checkRow(carryBox, {
        label: "Carry to the next session",
        checked: !carryOff.has(t),
        inputCls: "bts-walk-carry",
        onChange: (on) => {
          if (on) carryOff.delete(t);
          else carryOff.add(t);
          commit();
        },
      });
    };
    checkRow(row, {
      label: secret.text,
      checked: revealed.has(t),
      inputCls: "bts-walk-revealed",
      onChange: (on) => {
        if (on) revealed.add(t);
        else revealed.delete(t);
        drawCarry();
        commit();
      },
    });
    drawCarry();
  }
};
