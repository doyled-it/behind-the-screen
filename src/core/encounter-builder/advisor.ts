/**
 * The seam for AI suggestions (`ai-optional`, #13). Suggestions are shown as text and change
 * nothing. The built-in advisor is never available.
 */
export interface EncounterAdvisor {
  readonly id: string;
  isAvailable(): boolean;
  suggest(request: { campaign: string; summary: string }, signal?: AbortSignal): Promise<string[]>;
}

export const noEncounterAdvisor: EncounterAdvisor = {
  id: "none",
  isAvailable: () => false,
  suggest: () => Promise.resolve([]),
};
