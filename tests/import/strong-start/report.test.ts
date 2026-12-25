import { describe, expect, it } from "vitest";
import { formatImportReport } from "../../../src/core/import/strong-start/report";
import type { ImportPlan, PlannedNote } from "../../../src/core/import/strong-start/types";

function note(over: Partial<PlannedNote> & { path: string }): PlannedNote {
  return {
    ssType: "npc",
    action: "import",
    added: [],
    bodyAdded: "",
    warnings: [],
    before: "",
    after: "",
    ...over,
  };
}

describe("formatImportReport", () => {
  it("lists imports by type and the added keys", () => {
    const plan: ImportPlan = {
      ignored: 2,
      notes: [
        note({ path: "a/Mill.md", ssType: "campaign", added: [["bts-type", "campaign"]] }),
        note({
          path: "a/Ada.md",
          added: [
            ["bts-type", "npc"],
            ["bts-tags", ["a", "b"]],
          ],
          bodyAdded: "\n## Strong Start fields\n\n- x\n",
        }),
        note({ path: "a/Bo.md", added: [["bts-type", "npc"]] }),
      ],
    };
    expect(formatImportReport(plan)).toBe(
      [
        "Strong Start import (dry run)",
        "Notes to import: 3, skipped: 0, warnings: 0, not Strong Start: 2",
        "  campaign: 1",
        "  npc: 2",
        "",
        "Changes",
        "  a/Mill.md",
        "    + bts-type: campaign",
        "  a/Ada.md",
        "    + bts-type: npc",
        "    + bts-tags: a, b",
        "    + body: 4 lines",
        "  a/Bo.md",
        "    + bts-type: npc",
        "",
      ].join("\n"),
    );
  });

  it("lists skips and warnings", () => {
    const warning = { path: "a/Ada.md", code: "bad-field", message: "name is not text" };
    const plan: ImportPlan = {
      ignored: 0,
      notes: [
        note({ path: "a/Ada.md", added: [["bts-type", "npc"]], warnings: [warning] }),
        note({ path: "a/Old.md", action: "skip", reason: "already-standard" }),
      ],
    };
    expect(formatImportReport(plan)).toBe(
      [
        "Strong Start import (dry run)",
        "Notes to import: 1, skipped: 1, warnings: 1, not Strong Start: 0",
        "  npc: 1",
        "",
        "Changes",
        "  a/Ada.md",
        "    + bts-type: npc",
        "",
        "Skipped",
        "  a/Old.md: already-standard",
        "",
        "Warnings",
        "  a/Ada.md: bad-field: name is not text",
        "",
      ].join("\n"),
    );
  });

  it("says when nothing imports", () => {
    const plan: ImportPlan = {
      ignored: 4,
      notes: [note({ path: "a/Old.md", action: "skip", reason: "already-standard" })],
    };
    expect(formatImportReport(plan)).toBe(
      [
        "Strong Start import (dry run)",
        "Notes to import: 0, skipped: 1, warnings: 0, not Strong Start: 4",
        "Nothing to import.",
        "",
        "Skipped",
        "  a/Old.md: already-standard",
        "",
      ].join("\n"),
    );
  });
});
