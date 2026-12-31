import { describe, expect, it } from "vitest";
import type { CampaignContext, SessionRef } from "../../src/core/post-session/context";
import { defaultSession, nextSession } from "../../src/core/post-session/pick-session";

function s(number: number, status: SessionRef["status"]): SessionRef {
  return { path: `s/${number}.md`, name: `Session ${number}`, fm: {}, number, status };
}

function ctx(sessions: SessionRef[]): CampaignContext {
  return { sessions } as CampaignContext;
}

describe("defaultSession", () => {
  it("is the lowest session that is not played", () => {
    const c = ctx([s(1, "played"), s(2, "prepped"), s(3, "planned")]);
    expect(defaultSession(c)?.number).toBe(2);
  });
  it("counts an unknown status as not played", () => {
    expect(defaultSession(ctx([s(1, "played"), s(2, undefined)]))?.number).toBe(2);
  });
  it("is the latest played when all are played", () => {
    expect(defaultSession(ctx([s(1, "played"), s(2, "played")]))?.number).toBe(2);
  });
  it("is null with no sessions", () => {
    expect(defaultSession(ctx([]))).toBeNull();
  });
});

describe("nextSession", () => {
  const c = ctx([s(1, "played"), s(2, "prepped"), s(4, "planned")]);
  it("is the lowest number above the current one", () => {
    expect(nextSession(c, s(1, "played"))?.number).toBe(2);
    expect(nextSession(c, s(2, "prepped"))?.number).toBe(4);
  });
  it("is null after the last session", () => {
    expect(nextSession(c, s(4, "planned"))).toBeNull();
  });
});
