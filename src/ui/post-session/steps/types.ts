import type { CampaignContext, SessionRef } from "../../../core/post-session/context";
import type { Draft } from "../../../core/post-session/draft";
import type { DraftProvider } from "../../../core/post-session/draft-provider";

/** The draft keys a step form owns. */
export type StepKey = Exclude<keyof Draft, "sessionPath" | "createSessionNumber">;

export interface StepEnv {
  ctx: CampaignContext;
  provider: DraftProvider;
  draft: Draft;
  session: SessionRef | null;
  /** The session note text, or null when there is no session note yet. */
  sessionText: string | null;
  /** Store a step's answers, or pass undefined to leave the key absent. */
  set<K extends StepKey>(key: K, value: Draft[K] | undefined): void;
}

export type StepRender = (el: HTMLElement, env: StepEnv) => void;
