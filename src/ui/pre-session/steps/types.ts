import type { CampaignContext, SessionRef } from "../../../core/post-session/context";
import type { DraftProvider, DraftRequest } from "../../../core/post-session/draft-provider";
import type { PrepContext } from "../../../core/pre-session/context";
import type { PrepDraft, PrepDraftKey } from "../../../core/pre-session/draft";
import type { EncounterBuilder } from "../../../core/pre-session/encounter-builder";

export interface PrepStepEnv {
  prep: PrepContext;
  ctx: CampaignContext;
  provider: DraftProvider;
  builder: EncounterBuilder;
  draft: PrepDraft;
  session: SessionRef | null;
  /** Store a step's answers, or pass undefined to leave the key absent. */
  set<K extends PrepDraftKey>(key: K, value: PrepDraft[K] | undefined): void;
}

export type PrepStepRender = (el: HTMLElement, env: PrepStepEnv) => void;

/** Non-blank trimmed lines of a text box. */
export function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
}

/** What last session left behind: its recap and the names of the open threads. */
export function priorContext(prep: PrepContext): DraftRequest["context"] {
  const out: DraftRequest["context"] = [];
  if (prep.recap.trim() !== "") {
    out.push({ label: "Recap", path: prep.previous?.path ?? "", text: prep.recap });
  }
  const names = prep.threads.map((t) => t.name).filter((n) => n.trim() !== "");
  if (names.length > 0) out.push({ label: "Open threads", path: "", text: names.join("\n") });
  return out;
}
