import { describe, expect, it } from "vitest";
import type { Campaign } from "../../src/core/campaigns";
import { formatIntakeReport } from "../../src/core/intake/report";
import type { IntakeEntry, IntakePlan } from "../../src/core/intake/plan";

const campaign: Campaign = { id: "c", name: "The Dungeon Games", path: "c/C.md", folder: "c" };
const entry = (e: Partial<IntakeEntry>): IntakeEntry => ({
  id: "id1",
  name: "Wren Ash",
  path: "c/pcs/Wren Ash.md",
  action: "create",
  before: "",
  after: "",
  diff: [],
  ...e,
});

describe("formatIntakeReport", () => {
  it("says so when there is nothing to import", () => {
    expect(formatIntakeReport({ campaign, entries: [] })).toMatch(/No new characters/);
  });

  it("lists each entry with its action and the diff for conflicts only", () => {
    const plan: IntakePlan = {
      campaign,
      entries: [
        entry({}),
        entry({ id: "2", name: "Same", path: "c/pcs/Same.md", action: "unchanged" }),
        entry({
          id: "3",
          name: "Edited",
          path: "c/pcs/Edited.md",
          action: "conflict",
          diff: [
            { kind: "same", text: "keep" },
            { kind: "del", text: "old line" },
            { kind: "add", text: "new line" },
          ],
        }),
        entry({ id: "4", name: "", path: "", action: "rejected", reason: "bad-signature" }),
      ],
    };
    const text = formatIntakeReport(plan);
    expect(text).toContain("The Dungeon Games");
    expect(text).toMatch(/create\s+Wren Ash/);
    expect(text).toMatch(/unchanged\s+Same/);
    expect(text).toMatch(/conflict\s+Edited/);
    expect(text).toContain("- old line");
    expect(text).toContain("+ new line");
    expect(text).toContain("  keep");
    expect(text).toMatch(/rejected\s+id 4: bad-signature/);
    expect(text).toMatch(/1 to create, 1 unchanged, 1 conflict, 1 rejected/);
  });

  it("shortens a long hostile id", () => {
    const text = formatIntakeReport({
      campaign,
      entries: [
        entry({
          id: "x".repeat(500),
          name: "",
          path: "",
          action: "rejected",
          reason: "bad-signature",
        }),
      ],
    });
    expect(text.length).toBeLessThan(400);
  });
});
