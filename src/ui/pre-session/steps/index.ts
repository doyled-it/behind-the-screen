import type { PrepStepId } from "../../../core/pre-session/steps";
import { renderBrief } from "./brief";
import { renderEncounters } from "./encounters";
import { renderNpcs } from "./npcs";
import { renderPlaces } from "./places";
import { renderScenes } from "./scenes";
import { renderSecrets } from "./secrets";
import { renderStrongStart } from "./strong-start";
import { renderThreads } from "./threads";
import type { PrepStepRender } from "./types";

export const FORMS: Record<PrepStepId, PrepStepRender> = {
  "pre-brief": renderBrief,
  "pre-strong-start": renderStrongStart,
  "pre-threads": renderThreads,
  "pre-scenes": renderScenes,
  "pre-secrets": renderSecrets,
  "pre-npcs": renderNpcs,
  "pre-places": renderPlaces,
  "pre-encounters": renderEncounters,
};
