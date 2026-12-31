import { describe, expect, it } from "vitest";
import { noModelProvider, type DraftRequest } from "../../src/core/post-session/draft-provider";

describe("noModelProvider", () => {
  it("is unavailable and drafts nothing", async () => {
    expect(noModelProvider.id).toBe("none");
    expect(noModelProvider.isAvailable()).toBe(false);
    const request: DraftRequest = {
      kind: "log",
      campaign: "C",
      session: { number: 1, name: "Session 1" },
      input: "notes",
      context: [],
    };
    await expect(noModelProvider.draft(request)).resolves.toBeNull();
  });
});
