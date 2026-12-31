import { describe, expect, it } from "vitest";
import { applyImportPlan } from "../../../src/core/import/strong-start/apply";
import type { ImportPlan, PlannedNote } from "../../../src/core/import/strong-start/types";
import { WritableMemoryVault } from "../../helpers/writable-vault";

function note(path: string, before: string, after: string, action: "import" | "skip" = "import") {
  const planned: PlannedNote = {
    path,
    ssType: "npc",
    action,
    added: [],
    bodyAdded: "",
    warnings: [],
    before,
    after,
  };
  return planned;
}

const plan = (notes: PlannedNote[]): ImportPlan => ({ notes, ignored: 0 });

describe("applyImportPlan", () => {
  it("writes every imported note", async () => {
    const vault = new WritableMemoryVault({ "a.md": "a0", "b.md": "b0" });
    const result = await applyImportPlan(
      vault,
      plan([note("a.md", "a0", "a1"), note("b.md", "b0", "b1")]),
    );
    expect(result).toEqual({ written: ["a.md", "b.md"], conflicts: [], rolledBack: [] });
    expect(vault.files.get("a.md")).toBe("a1");
    expect(vault.files.get("b.md")).toBe("b1");
  });

  it("reports a changed note as a conflict and leaves it alone", async () => {
    const vault = new WritableMemoryVault({ "a.md": "edited", "b.md": "b0" });
    const result = await applyImportPlan(
      vault,
      plan([note("a.md", "a0", "a1"), note("b.md", "b0", "b1")]),
    );
    expect(result.conflicts).toEqual(["a.md"]);
    expect(result.written).toEqual(["b.md"]);
    expect(vault.files.get("a.md")).toBe("edited");
  });

  it("reports a note that vanished after the plan as a conflict and applies the rest", async () => {
    const vault = new WritableMemoryVault({ "b.md": "b0" });
    const result = await applyImportPlan(
      vault,
      plan([note("a.md", "a0", "a1"), note("b.md", "b0", "b1")]),
    );
    expect(result.conflicts).toEqual(["a.md"]);
    expect(result.written).toEqual(["b.md"]);
    expect(result.failed).toBeUndefined();
    expect(vault.files.get("b.md")).toBe("b1");
  });

  it("restores earlier writes when a later write fails", async () => {
    const vault = new WritableMemoryVault({ "a.md": "a0", "b.md": "b0", "c.md": "c0" });
    vault.failWrite.add("c.md");
    const result = await applyImportPlan(
      vault,
      plan([note("a.md", "a0", "a1"), note("b.md", "b0", "b1"), note("c.md", "c0", "c1")]),
    );
    expect(result.failed).toEqual({ path: "c.md", message: "write failed: c.md" });
    expect(result.rolledBack).toEqual(["a.md", "b.md"]);
    expect(vault.files.get("a.md")).toBe("a0");
    expect(vault.files.get("b.md")).toBe("b0");
    expect(vault.files.get("c.md")).toBe("c0");
  });

  it("does not throw when a restore also fails", async () => {
    const vault = new WritableMemoryVault({ "a.md": "a0", "b.md": "b0", "c.md": "c0" });
    const original = vault.write.bind(vault);
    vault.write = (path, text) =>
      path === "a.md" && text === "a0"
        ? Promise.reject(new Error("restore failed"))
        : original(path, text);
    vault.failWrite.add("c.md");
    const result = await applyImportPlan(
      vault,
      plan([note("a.md", "a0", "a1"), note("b.md", "b0", "b1"), note("c.md", "c0", "c1")]),
    );
    expect(result.failed?.path).toBe("c.md");
    expect(result.rolledBack).toEqual(["b.md"]);
  });

  it("never reads or writes a skipped note", async () => {
    const vault = new WritableMemoryVault({ "a.md": "a0" });
    const result = await applyImportPlan(vault, plan([note("a.md", "a0", "a0", "skip")]));
    expect(result.written).toEqual([]);
    expect(vault.writes).toEqual([]);
  });

  it("is a no-op when the plan holds no import", async () => {
    const vault = new WritableMemoryVault({ "a.md": "a1" });
    const result = await applyImportPlan(vault, plan([note("a.md", "a1", "a1", "skip")]));
    expect(result).toEqual({ written: [], conflicts: [], rolledBack: [] });
    expect(vault.writes).toEqual([]);
  });
});
