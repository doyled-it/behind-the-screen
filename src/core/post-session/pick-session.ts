import type { CampaignContext, SessionRef } from "./context";

/** The lowest-numbered session not yet played, else the latest played one, else null. */
export function defaultSession(ctx: CampaignContext): SessionRef | null {
  const open = ctx.sessions.find((s) => s.status !== "played");
  if (open) return open;
  return ctx.sessions[ctx.sessions.length - 1] ?? null;
}

/** The session with the lowest number above `current`. */
export function nextSession(ctx: CampaignContext, current: SessionRef): SessionRef | null {
  return ctx.sessions.find((s) => s.number > current.number) ?? null;
}
