import { describe, expect, it } from "vitest";
import { completedSteps, emptyDraft } from "../../src/core/post-session/draft";
import { STEPS } from "../../src/core/post-session/steps";

describe("STEPS", () => {
  it("lists the eight steps in order with help and an icon", () => {
    expect(STEPS.map((x) => x.id)).toEqual([
      "post-when",
      "post-log",
      "post-secrets",
      "post-npcs",
      "post-threads",
      "post-loot",
      "post-places",
      "post-next",
    ]);
    for (const step of STEPS) {
      expect(step.title).not.toBe("");
      expect(step.help).not.toBe("");
      expect(step.icon).not.toBe("");
      expect(`${step.title}${step.help}`).not.toContain("\u2014");
    }
  });
});

describe("emptyDraft and completedSteps", () => {
  it("starts with no steps done", () => {
    const d = emptyDraft("a.md");
    expect(d).toEqual({ sessionPath: "a.md" });
    expect(completedSteps(d)).toEqual([]);
  });
  it("reports present keys in spec order", () => {
    const d = emptyDraft(null);
    d.next = { seeds: [], createNext: false };
    d.log = { gm: "x", recap: "y" };
    d.threads = { updates: [], added: [] };
    expect(completedSteps(d)).toEqual(["post-log", "post-threads", "post-next"]);
  });
});
