export type DraftKind =
  | "log"
  | "recap"
  | "npc-update"
  | "thread-update"
  | "next-seeds"
  | "strong-start"
  | "scene-ideas"
  | "secret-ideas";

/** The full outbound payload of a draft request, so a caller can show it before sending. */
export interface DraftRequest {
  kind: DraftKind;
  /** The campaign name. */
  campaign: string;
  session: { number: number; name: string };
  /** The DM's rough notes for that field. */
  input: string;
  /** Existing note text the step chose to include. */
  context: { label: string; path: string; text: string }[];
}

export interface DraftProvider {
  /** `"none"` for the built-in provider. */
  readonly id: string;
  /** True when the provider tells the DM about a cancelled or failed draft itself. */
  readonly reportsOwnOutcome?: true;
  isAvailable(): boolean;
  draft(request: DraftRequest, signal?: AbortSignal): Promise<string | null>;
}

export const noModelProvider: DraftProvider = {
  id: "none",
  isAvailable: () => false,
  draft: () => Promise.resolve(null),
};
