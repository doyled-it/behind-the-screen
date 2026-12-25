import type { StepId } from "../../../core/post-session/steps";
import { renderLog } from "./log";
import { renderLoot } from "./loot";
import { renderNext } from "./next";
import { renderNpcs } from "./npcs";
import { renderPlaces } from "./places";
import { renderSecrets } from "./secrets";
import { renderThreads } from "./threads";
import type { StepRender } from "./types";
import { renderWhen } from "./when";

export const FORMS: Record<StepId, StepRender> = {
  "post-when": renderWhen,
  "post-log": renderLog,
  "post-secrets": renderSecrets,
  "post-npcs": renderNpcs,
  "post-threads": renderThreads,
  "post-loot": renderLoot,
  "post-places": renderPlaces,
  "post-next": renderNext,
};
