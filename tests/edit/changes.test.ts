import { describe, expect, it } from "vitest";
import {
  applyChangeSet,
  findStale,
  lineDiff,
  summarise,
  undoJournal,
  type ChangeSet,
} from "../../src/core/edit/changes";
import { InMemoryWritableVault } from "../helpers/in-memory-writable-vault";

const START = { "a.md": "one\ntwo\n", "b.md": "keep\n" };

function set(): ChangeSet {
  return {
    label: "Test run",
    notes: [],
    changes: [
      { path: "a.md", kind: "modify", before: "one\ntwo\n", after: "one\n2\n" },
      { path: "c.md", kind: "create", after: "new\n" },
    ],
  };
}

describe("lineDiff", () => {
  it("marks adds", () => {
    expect(lineDiff("a\n", "a\nb\n")).toEqual([
      { op: "same", text: "a" },
      { op: "add", text: "b" },
    ]);
  });
  it("marks deletes", () => {
    expect(lineDiff("a\nb\n", "a\n")).toEqual([
      { op: "same", text: "a" },
      { op: "del", text: "b" },
    ]);
  });
  it("marks a replace as del then add", () => {
    expect(lineDiff("a\nb\nc\n", "a\nX\nc\n")).toEqual([
      { op: "same", text: "a" },
      { op: "del", text: "b" },
      { op: "add", text: "X" },
      { op: "same", text: "c" },
    ]);
  });
  it("is all same when identical", () => {
    expect(lineDiff("a\nb", "a\nb").every((l) => l.op === "same")).toBe(true);
  });
  it("is all adds for a create", () => {
    expect(lineDiff("", "x\ny\n")).toEqual([
      { op: "add", text: "x" },
      { op: "add", text: "y" },
    ]);
  });
});

describe("summarise", () => {
  it("counts creates and modifies", () => {
    expect(summarise(set())).toEqual({ created: 1, modified: 1 });
  });
});

describe("applyChangeSet", () => {
  it("writes creates and modifies and returns a journal", async () => {
    const vault = new InMemoryWritableVault(START);
    const res = await applyChangeSet(vault, set(), () => new Date("2026-12-25T10:00:00Z"));
    expect(res.ok).toBe(true);
    expect(vault.snapshot()).toEqual({ "a.md": "one\n2\n", "b.md": "keep\n", "c.md": "new\n" });
    if (res.ok) {
      expect(res.journal.at).toBe("2026-12-25T10:00:00.000Z");
      expect(res.journal.label).toBe("Test run");
      expect(res.journal.files.map((f) => f.path)).toEqual(["a.md", "c.md"]);
    }
  });

  it("writes nothing when one file is stale, and lists it", async () => {
    const vault = new InMemoryWritableVault({ ...START, "a.md": "one\nchanged\n" });
    const before = vault.snapshot();
    const res = await applyChangeSet(vault, set());
    expect(res).toEqual({ ok: false, stale: ["a.md"] });
    expect(vault.snapshot()).toEqual(before);
  });

  it("treats a create onto an existing path as stale", async () => {
    const vault = new InMemoryWritableVault({ ...START, "c.md": "already here" });
    expect(await findStale(vault, set())).toEqual(["c.md"]);
    const res = await applyChangeSet(vault, set());
    expect(res.ok).toBe(false);
    expect(vault.snapshot()["a.md"]).toBe("one\ntwo\n");
  });

  it("treats a modify of a missing file as stale", async () => {
    const vault = new InMemoryWritableVault({ "b.md": "keep\n" });
    expect(await findStale(vault, set())).toContain("a.md");
  });
});

describe("undoJournal", () => {
  it("restores a modified file and removes a created one", async () => {
    const vault = new InMemoryWritableVault(START);
    const res = await applyChangeSet(vault, set());
    if (!res.ok) throw new Error("apply failed");
    const undone = await undoJournal(vault, res.journal);
    expect(undone).toEqual({ restored: ["a.md", "c.md"], skipped: [] });
    expect(vault.snapshot()).toEqual(START);
  });

  it("skips a file edited after apply and reports it", async () => {
    const vault = new InMemoryWritableVault(START);
    const res = await applyChangeSet(vault, set());
    if (!res.ok) throw new Error("apply failed");
    await vault.modify("a.md", "one\n2\n", "one\n2\nmy own edit\n");
    const undone = await undoJournal(vault, res.journal);
    expect(undone).toEqual({ restored: ["c.md"], skipped: ["a.md"] });
    expect(vault.snapshot()["a.md"]).toBe("one\n2\nmy own edit\n");
    expect("c.md" in vault.snapshot()).toBe(false);
  });

  it("skips a created file that is already gone", async () => {
    const vault = new InMemoryWritableVault(START);
    const res = await applyChangeSet(vault, set());
    if (!res.ok) throw new Error("apply failed");
    await vault.remove("c.md");
    const undone = await undoJournal(vault, res.journal);
    expect(undone.skipped).toEqual(["c.md"]);
  });
});

describe("InMemoryWritableVault", () => {
  it("rejects create on an existing path and modify on a mismatch", async () => {
    const vault = new InMemoryWritableVault(START);
    await expect(vault.create("a.md", "x")).rejects.toThrow();
    await expect(vault.modify("a.md", "nope", "x")).rejects.toThrow();
  });
});
